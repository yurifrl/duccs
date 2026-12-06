import type {
  ConversationEntry,
  DuckMemory,
  DuckSpec,
  Engine,
  MessagePart,
  ModelRef,
  ProjectPaths,
  PromptSection,
  TurnOutcome,
  WakeRequest,
} from "@duck/contracts"
import { MessagePartSchema } from "@duck/contracts"

import type { WaitTable } from "../engine/waits"
import type { HookBus } from "../hooks/bus"
import { describeError, type Logger } from "../log"
import type { RoomLog } from "../rooms/log"
import type { DocumentStore } from "../storage/documents"
import { type DuckCatalog, resolveDuck, type ResolvedDuck } from "./resolve"
import type { DuckRegistry } from "./registry"
import type { TurnQueue } from "./queue"
import type { ToolPipeline } from "./tool-pipeline"
import type { TurnClock, TurnTimings } from "./clock"

/**
 * One duck's turn (§3, §4, §5). The session resolves the spec, assembles the
 * prompt, admits the turn to the engine and then drives it: every call the
 * engine parks runs through the tool pipeline, until the conversation has
 * nothing left to run. A code duck never reaches the engine — its driver returns
 * the parts, and the core commits them as the duck's message.
 *
 * A turn is offered to the conversation's queue, so a second wake while it runs
 * takes the one coalescing slot instead of starting a second turn.
 */

/**
 * How long the turn loop sleeps between looks at the parked calls, in ms (§5).
 * The engine pushes no event when a call parks, so the loop has to look.
 */
const DRIVE_POLL_MS = 50

export interface TurnRequest {
  roomId: string
  duckId: string
  /** The wake's or the routine's instruction, the turn's input (§4). */
  instruction: string
  /** The room digest, which a blind duck is not shown (§3). */
  digest: string
  /** The engine's request id for this turn, derived from the event and the duck (§4). */
  ref: string
  /** Set when the turn answers a message (§6). */
  threadRoot?: string
}

export interface TurnReport {
  outcome: TurnOutcome
  /** What the duck said, in the order it said it. */
  parts: MessagePart[]
  /** When each step of the turn happened, in epoch ms (§8). */
  timings: TurnTimings
  /** The two sizes that decide how long the provider takes to start answering (§8). */
  promptChars: number
  inputChars: number
  /** Extra wakes the `duck.turn.settled` handlers asked for (§2). */
  wakes: WakeRequest[]
}

export interface SessionOptions {
  engine: Engine
  hooks: HookBus
  log: Logger
  queue: TurnQueue
  pipeline: ToolPipeline
  registry: DuckRegistry
  documents: DocumentStore
  /** Where a turn's milliseconds go, for the reaction record and the drive script (§8). */
  clock?: TurnClock
  roomLog: RoomLog
  catalog: DuckCatalog
  waits: WaitTable
  paths: Pick<ProjectPaths, "rooms" | "ducks" | "skills">
  /** One room's tab ids, so a duck's message raises their unread marks (§1, §4). */
  tabIds: (roomId: string) => Promise<string[]>
  /** The app's default model, used by a duck that names none (§3, §11). */
  defaultModel?: ModelRef
}

export interface DuckSession {
  /** Runs one turn through its conversation's queue, and reports how it ended. */
  run(request: TurnRequest): Promise<TurnReport>
}

export function createDuckSession(options: SessionOptions): DuckSession {
  const { engine, hooks, log, queue, pipeline, waits } = options

  async function run(request: TurnRequest): Promise<TurnReport> {
    const spec = await options.registry.get(request.duckId)
    if (spec === undefined) throw new Error(`no duck "${request.duckId}"`)
    const resolved = await resolveDuck(spec, {
      roomId: request.roomId,
      catalog: options.catalog,
      defaultModel: options.defaultModel,
      memories: await readMemories(request.duckId),
      paths: options.paths,
      addSections: (sections) => addHookSections(spec, sections),
    })

    let settle: (report: TurnReport) => void = () => {}
    const report = new Promise<TurnReport>((resolve) => {
      settle = resolve
    })
    queue.offer(
      resolved.conversationId,
      async () => {
        settle(await execute(request, spec, resolved))
      },
      () => {
        // A newer wake took this turn's slot before it started: the room is told
        // the turn was interrupted, and its caller is not left waiting (§4).
        settle({
          outcome: { status: "interrupted", tokens: 0, costUsd: 0 },
          parts: [],
          wakes: [],
          timings: options.clock?.take(resolved.conversationId) ?? {},
          promptChars: resolved.system.length,
          inputChars: 0,
        })
      },
    )
    return report
  }

  /** One turn's body: never throws, so a failed turn still reports and settles. */
  async function execute(
    request: TurnRequest,
    spec: DuckSpec,
    resolved: ResolvedDuck,
  ): Promise<TurnReport> {
    try {
      const parts =
        resolved.driver === "model"
          ? await runModelTurn(request, resolved)
          : await runDriver(request, spec, resolved)
      await postParts(request, spec, parts)
      options.clock?.mark(resolved.conversationId, "posted")
      const held = waits.held(resolved.conversationId).length
      const outcome: TurnOutcome = { status: held > 0 ? "parked" : "ok", tokens: 0, costUsd: 0 }
      return {
        outcome,
        parts,
        wakes: await settleHook(spec, outcome),
        timings: options.clock?.take(resolved.conversationId) ?? {},
        promptChars: resolved.system.length,
        inputChars: request.instruction.length,
      }
    } catch (error) {
      const outcome: TurnOutcome = {
        status: "error",
        tokens: 0,
        costUsd: 0,
        error: describeError(error),
      }
      log.error("ducks", "a turn failed and the room was told", {
        duckId: spec.id,
        roomId: request.roomId,
        error: outcome.error,
      })
      return {
        outcome,
        parts: [],
        wakes: await settleHook(spec, outcome),
        timings: options.clock?.take(resolved.conversationId) ?? {},
        promptChars: resolved.system.length,
        inputChars: request.instruction.length,
      }
    }
  }

  /** A model duck: the engine runs the turn, and the core answers its calls. */
  async function runModelTurn(
    request: TurnRequest,
    resolved: ResolvedDuck,
  ): Promise<MessagePart[]> {
    if (resolved.model === undefined) {
      throw new Error(`duck "${resolved.spec.id}" has no model and the app default is unset`)
    }
    const conversationId = resolved.conversationId
    await engine.configure(conversationId, {
      system: resolved.system,
      tools: resolved.tools,
      model: resolved.model,
    })

    // The engine's entry ids are inclusive when read after a cursor, so the
    // cursor is a boundary and not a floor: it is read as a position and the
    // read is filtered by it, never trusted to exclude it (§5, and the adapter's
    // own note that the ids are compared, not parsed).
    const before = await engine.reader.entries(conversationId)
    const cursor = before.at(-1)?.id
    await engine.submit(conversationId, request.instruction, request.ref)
    options.clock?.mark(conversationId, "submitted")
    await drive(conversationId, resolved.spec)
    const after = await engine.reader.entries(
      conversationId,
      cursor === undefined ? {} : { after: cursor },
    )
    return partsSince(after, cursor)
  }

  /**
   * Drives one admitted turn until nothing in it can run any more (§5).
   *
   * A turn is over when the engine is idle *and* nothing is parked. A parked call
   * counts as live, so waiting on idle while one waits would block forever: the
   * loop polls the parked calls, answers them, and only then waits for the engine
   * to settle. `maxTurns` bounds the answers, not the model's own streaming.
   */
  async function drive(conversationId: string, spec: DuckSpec): Promise<void> {
    const maxRounds = spec.limits.maxTurns
    let answered = 0
    let idle = false
    let failure: { error: unknown } | undefined
    const settled = engine.reader.idle(conversationId).then(
      () => {
        idle = true
      },
      (error: unknown) => {
        // The turn died in the engine; the loop stops and the caller reports it (§5).
        failure = { error }
        idle = true
      },
    )
    for (;;) {
      await markFirstSteps(conversationId)
      const parked = await engine.reader.pending(conversationId)
      if (parked.length > 0) {
        answered += 1
        if (answered > maxRounds) {
          throw new Error(`the turn exceeded ${maxRounds} rounds of tool calls`)
        }
        await pipeline.drain(conversationId)
        continue
      }
      if (idle) {
        if (failure !== undefined) throw failure.error
        return
      }
      await Promise.race([settled, pause(DRIVE_POLL_MS)])
    }
  }

  /**
   * The first token and the first parked call, read off the engine's live view
   * (§5, §8): the two moments a turn's latency is judged at.
   */
  async function markFirstSteps(conversationId: string): Promise<void> {
    if (options.clock === undefined) return
    const live = await engine.reader.live(conversationId)
    if (live.text !== "") options.clock.mark(conversationId, "firstToken")
    if (live.calls.length > 0) options.clock.mark(conversationId, "firstCall")
  }

  /** A code duck: its driver returns the parts, and no model is called (§3). */
  async function runDriver(
    request: TurnRequest,
    spec: DuckSpec,
    resolved: ResolvedDuck,
  ): Promise<MessagePart[]> {
    if (resolved.driver === "model") throw new Error("a model duck has no code driver")
    return resolved.driver.run({
      spec,
      roomId: request.roomId,
      conversationId: resolved.conversationId,
      instruction: request.instruction,
      digest: request.digest,
      blind: spec.blind,
    })
  }

  async function postParts(
    request: TurnRequest,
    spec: DuckSpec,
    parts: readonly MessagePart[],
  ): Promise<void> {
    if (parts.length === 0) {
      // A turn that produced nothing must not look like one that was never offered (§5).
      log.warn("ducks", "a turn ended without a single part; nothing was posted", {
        duckId: spec.id,
        roomId: request.roomId,
        ref: request.ref,
      })
      return
    }
    await options.roomLog.append({
      roomId: request.roomId,
      author: spec.id,
      parts: [...parts],
      unreadTabs: await options.tabIds(request.roomId),
      ...(request.threadRoot === undefined ? {} : { threadRoot: request.threadRoot }),
    })
  }

  async function settleHook(spec: DuckSpec, outcome: TurnOutcome): Promise<WakeRequest[]> {
    const draft = await hooks.emit("duck.turn.settled", {
      duck: spec,
      outcome,
      tokens: outcome.tokens,
      costUsd: outcome.costUsd,
    })
    return draft.wake ?? []
  }

  /** The sections `prompt.build` handlers add, appended after the base ones (§2, §3). */
  async function addHookSections(
    spec: DuckSpec,
    sections: PromptSection[],
  ): Promise<PromptSection[]> {
    const built = await hooks.emit("prompt.build", { spec, sections })
    const added = built.sections ?? []
    return added.length === 0 ? sections : [...sections, ...added]
  }

  async function readMemories(duckId: string): Promise<DuckMemory | undefined> {
    const document = await options.documents.read("duck-memory", duckId)
    return document === undefined ? undefined : (document.body as DuckMemory)
  }

  return { run }
}

/**
 * The parts a turn added, in transcript order (§5). The engine's page is
 * inclusive of the boundary entry, so the cursor a turn started after is skipped
 * by hand: an answer never repeats the entry before it.
 */
export function partsSince(
  entries: readonly ConversationEntry[],
  boundary?: string,
): MessagePart[] {
  const parts: MessagePart[] = []
  let inside = boundary === undefined
  for (const entry of entries) {
    if (!inside) {
      inside = entry.id === boundary
      continue
    }
    if (entry.part !== undefined) {
      const part = MessagePartSchema.safeParse(entry.part)
      if (part.success) parts.push(part.data)
      continue
    }
    if (entry.kind === "tool-result" || entry.kind === "user") continue
    if (entry.content === "") continue
    parts.push({ type: "text", text: entry.content })
  }
  return parts
}

/** A promise that resolves after `ms`, for the turn loop's look at the parked calls (§5). */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

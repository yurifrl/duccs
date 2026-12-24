import { randomUUID } from "node:crypto"

import {
  DRIVE_POLL_MS,
  PROVIDER_RETRIES,
  PROVIDER_RETRY_PAUSE_MS,
  type DuckInput,
  type DuckMemory,
  type DuckSpec,
  type Engine,
  type EventPayloads,
  type HarnessTurn,
  type Message,
  type MessagePart,
  type ModelRef,
  type ProjectPaths,
  MODEL_DRIVER_ID,
  type PromptSection,
  partsOf,
  type TurnOutcome,
  type WakeRequest,
  SYSTEM_AUTHOR,
} from "@duck/contracts"

import type { WaitTable } from "../engine/waits"
import type { HookBus } from "../hooks/bus"
import { describeError, type Logger } from "../log"
import type { RoomLog } from "../rooms/log"
import type { DocumentStore } from "../storage/documents"
import type { TurnClock, TurnTimings } from "./clock"
import type { DebugTrace } from "../debug/trace"
import type { TurnRef } from "./parts"
import type { TurnQueue } from "./queue"
import type { DuckRegistry } from "./registry"
import { type DuckCatalog, parseConversation, type ResolvedDuck, resolveDuck } from "./resolve"
import { spokenParts } from "./prompt"
import type { ToolPipeline } from "./tool-pipeline"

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
  /**
   * Set by a workshop replay (§8): the spec under test, resolved instead of the
   * saved one, and the scratch conversation it runs in. A scratch turn posts
   * nothing, wakes nobody, and streams its parts marked `replay`.
   */
  scratch?: {
    conversationId: string
    spec?: DuckSpec
  }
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
  /** The recent lines of each conversation's trace, for the debug views (§8). */
  trace?: DebugTrace
  roomLog: RoomLog
  catalog: DuckCatalog
  waits: WaitTable
  paths: Pick<ProjectPaths, "dataDir" | "rooms" | "ducks" | "skills">
  /** One room's tab ids, so a duck's message raises their unread marks (§1, §4). */
  tabIds: (roomId: string) => Promise<string[]>
  /** The app's default model, used by a duck that names none (§3, §11). */
  defaultModel?: ModelRef
  /**
   * A turn's two edges, so a client shows the duck working and then stops (§11).
   */
  onTurn?: (edge: EventPayloads["turn"]) => void
}

export interface DuckSession {
  /** Runs one turn through its conversation's queue, and reports how it ended. */
  run(request: TurnRequest): Promise<TurnReport>
  /** Opens the turn a plugin driver is running, for a driver that brings its own agent loop (§3, §5). */
  open(input: DuckInput): Promise<HarnessTurn>
}

export function createDuckSession(options: SessionOptions): DuckSession {
  const { engine, hooks, log, queue, pipeline, waits } = options
  /** The turn each running plugin driver is in, by conversation, and the next live slot it writes. */
  const driverTurns = new Map<string, { turn: TurnRef; slot: number }>()
  /** The entries the model turn in flight wrote, by conversation, until its message is posted (§8). */
  const spans = new Map<string, NonNullable<Message["turn"]>>()

  /** A spec resolved for one room: the prompt, the tools, the model and the mounts (§3). */
  async function resolveFor(spec: DuckSpec, roomId: string): Promise<ResolvedDuck> {
    return resolveDuck(spec, {
      roomId,
      catalog: options.catalog,
      defaultModel: options.defaultModel,
      memories: await readMemories(spec.id),
      paths: options.paths,
      addSections: (sections) => addHookSections(spec, sections),
    })
  }

  async function open(input: DuckInput): Promise<HarnessTurn> {
    const resolved = await resolveFor(input.spec, input.roomId)
    // A driver opened outside a running turn (a test, a probe) still gets a turn of its own.
    const held = driverTurns.get(input.conversationId) ?? { turn: { id: randomUUID() }, slot: 0 }
    const { roomId, duckId } = parseConversation(input.conversationId)
    return {
      system: resolved.system,
      tools: resolved.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
      model: resolved.model,
      mounts: resolved.mounts,
      call: (request) =>
        pipeline.direct(
          { conversationId: input.conversationId, ...request },
          held.turn,
          () => held.slot++,
        ),
      say: (part) =>
        pipeline.say({ roomId, duckId, turnId: held.turn.id, slot: held.slot++, part }),
    }
  }

  async function run(request: TurnRequest): Promise<TurnReport> {
    const spec = request.scratch?.spec ?? (await options.registry.get(request.duckId))
    if (spec === undefined) throw new Error(`no duck "${request.duckId}"`)
    const saved = await resolveFor(spec, request.roomId)
    // A scratch turn keeps the saved duck's conversation untouched: it runs in
    // the id the workshop minted, so its transcript is its own (§8).
    const resolved =
      request.scratch === undefined
        ? saved
        : { ...saved, conversationId: request.scratch.conversationId }

    let settle: (report: TurnReport) => void = () => {}
    const report = new Promise<TurnReport>((resolve) => {
      settle = resolve
    })
    queue.offer(
      { conversationId: resolved.conversationId, roomId: request.roomId },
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
    /** A replay runs in a scratch conversation: nothing it says reaches the room (§8). */
    const scratch = request.scratch !== undefined
    /** The model turn this run opened: its edges bracket the whole turn (§11). */
    let open: string | undefined
    const edge = (state: "started" | "settled", outcome?: TurnOutcome): void => {
      if (open === undefined || scratch) return
      options.onTurn?.({
        roomId: request.roomId,
        duckId: spec.id,
        turnId: open,
        state,
        ...(outcome === undefined ? {} : { outcome }),
      })
    }
    try {
      if (!scratch) options.trace?.note(resolved.conversationId, "core", "turn started")
      const written =
        resolved.driver === MODEL_DRIVER_ID
          ? await runModelTurn(request, resolved, (id) => {
              open = id
              edge("started")
            })
          : await runDriver(request, spec, resolved, (id) => {
              open = id
              edge("started")
            })
      // A duck that read the message and chose to stay silent posts nothing, and that is not
      // a turn that failed to answer: the room is told nothing either way.
      const parts = spokenParts(written)
      const silent = written.length > 0 && parts.length === 0
      if (!scratch && !silent) await postParts(request, resolved, parts, resolved.conversationId)
      options.clock?.mark(resolved.conversationId, "posted")
      const held = waits.held(resolved.conversationId).length
      const outcome: TurnOutcome = { status: held > 0 ? "parked" : "ok", tokens: 0, costUsd: 0 }
      if (!scratch) {
        options.trace?.note(
          resolved.conversationId,
          "core",
          held > 0 ? `turn parked · ${held} call(s) waiting` : `turn settled · ${parts.length} part(s)`,
        )
      }
      edge("settled", outcome)
      return {
        outcome,
        parts,
        wakes: scratch ? [] : await settleHook(spec, outcome),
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
      if (!scratch) options.trace?.note(resolved.conversationId, "error", `turn failed · ${outcome.error ?? "unknown error"}`)
      edge("settled", outcome)
      log.error("ducks", "a turn failed and the room was told", {
        duckId: spec.id,
        roomId: request.roomId,
        error: outcome.error,
      })
      return {
        outcome,
        parts: [],
        wakes: scratch ? [] : await settleHook(spec, outcome),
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
    started: (turnId: string) => void,
  ): Promise<MessagePart[]> {
    const model = resolved.model ?? options.defaultModel
    if (model === undefined) {
      throw new Error(`duck "${resolved.spec.id}" has no model and the app default is unset`)
    }
    const conversationId = resolved.conversationId
    await engine.configure(conversationId, {
      system: resolved.system,
      tools: resolved.tools,
      model,
    })

    const before = await engine.reader.entries(conversationId)
    const cursor = before.at(-1)?.id
    const turn: TurnRef = {
      id: randomUUID(),
      ...(cursor === undefined ? {} : { cursor }),
      ...(request.scratch === undefined ? {} : { replay: true }),
    }
    started(turn.id)
    if (request.scratch === undefined) {
      options.trace?.note(
        conversationId,
        "engine",
        `submitted to engine · ${model.provider}/${model.model}${model.thinking === undefined ? "" : ` · thinking ${model.thinking}`}`,
      )
    }
    await engine.submit(conversationId, request.instruction, request.ref)
    options.clock?.mark(conversationId, "submitted")
    await drive(conversationId, resolved.spec, turn)
    // A provider that refuses one request and takes the next (a gateway's passing 401, a rate limit,
    // a 5xx) should not cost the person their duck's answer: the same instruction is offered again,
    // a bounded number of times, each under its own ref so the engine admits it as new work.
    for (let attempt = 1; attempt <= PROVIDER_RETRIES; attempt += 1) {
      const failure = (await engine.reader.live(conversationId)).failure
      if (failure === undefined || !isPassingProviderError(failure)) break
      log.warn("ducks", "the provider refused the turn; offering it again", {
        duckId: resolved.spec.id,
        attempt,
        detail: failure.detail,
      })
      if (request.scratch === undefined) {
        options.trace?.note(
          conversationId,
          "provider",
          `provider refused the turn (${failure.reason}${failure.detail === undefined ? "" : `: ${failure.detail}`}) — retry ${attempt}`,
        )
      }
      await pause(PROVIDER_RETRY_PAUSE_MS * attempt)
      await engine.submit(conversationId, request.instruction, `${request.ref}#retry${attempt}`)
      await drive(conversationId, resolved.spec, turn)
    }
    const after = await engine.reader.entries(
      conversationId,
      cursor === undefined ? {} : { after: cursor },
    )
    const until = after.at(-1)?.id
    if (until !== undefined && until !== cursor) {
      spans.set(conversationId, { ...(cursor === undefined ? {} : { after: cursor }), until })
    }
    return partsOf(after, cursor === undefined ? {} : { after: cursor })
  }

  /**
   * Drives one admitted turn until nothing in it can run any more (§5).
   *
   * A turn is over when the engine is idle *and* nothing is parked. A parked call
   * counts as live, so waiting on idle while one waits would block forever: the
   * loop polls the parked calls, answers them, and only then waits for the engine
   * to settle. `maxTurns` bounds the answers, not the model's own streaming.
   */
  async function drive(conversationId: string, spec: DuckSpec, turn: TurnRef): Promise<void> {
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
        // Calls already waiting on a person or another duck are not a new round: the loop waits
        // with them, and the limit counts only the rounds in which a tool actually ran.
        const ran = await pipeline.drain(conversationId, turn)
        if (ran > 0) {
          answered += 1
          if (answered > maxRounds) {
            throw new Error(`the turn exceeded ${maxRounds} rounds of tool calls`)
          }
          continue
        }
        await Promise.race([settled, pause(DRIVE_POLL_MS)])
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
    if (live.text !== "" && options.clock.peek(conversationId)?.firstToken === undefined) {
      options.clock.mark(conversationId, "firstToken")
      options.trace?.note(conversationId, "engine", `first token · ${live.text.length} char(s)`)
    }
    if (live.calls.length > 0 && options.clock.peek(conversationId)?.firstCall === undefined) {
      options.clock.mark(conversationId, "firstCall")
      options.trace?.note(conversationId, "engine", `first call · ${live.calls.map((call) => call.name).join(", ")}`)
    }
  }

  /** A code duck: its driver returns the parts, and no model is called (§3). */
  async function runDriver(
    request: TurnRequest,
    spec: DuckSpec,
    resolved: ResolvedDuck,
    started: (turnId: string) => void,
  ): Promise<MessagePart[]> {
    if (resolved.driver === MODEL_DRIVER_ID) throw new Error("a model duck has no code driver")
    const turn: TurnRef = {
      id: randomUUID(),
      ...(request.scratch === undefined ? {} : { replay: true }),
    }
    driverTurns.set(resolved.conversationId, { turn, slot: 0 })
    started(turn.id)
    try {
      return await resolved.driver.run({
        spec,
        roomId: request.roomId,
        conversationId: resolved.conversationId,
        instruction: request.instruction,
        digest: request.digest,
        blind: spec.blind,
      })
    } finally {
      driverTurns.delete(resolved.conversationId)
    }
  }

  async function postParts(
    request: TurnRequest,
    resolved: ResolvedDuck,
    parts: readonly MessagePart[],
    conversationId: string,
  ): Promise<void> {
    // The span of the conversation this turn wrote, so the message can show how it was written (§8).
    const span = spans.get(conversationId)
    spans.delete(conversationId)
    if (parts.length === 0) {
      // A turn that produced nothing must not look like one that was never offered (§5).
      // The engine keeps why a run ended without an answer; the room is told, so a duck that went
      // quiet because its provider refused is not mistaken for one that had nothing to say.
      const live =
        resolved.driver === MODEL_DRIVER_ID ? await engine.reader.live(conversationId) : undefined
      log.warn("ducks", "a turn ended without a single part", {
        duckId: resolved.spec.id,
        roomId: request.roomId,
        ref: request.ref,
        ...(live?.failure === undefined ? {} : { failure: live.failure }),
      })
      if (live?.failure === undefined) return
      await options.roomLog.append({
        roomId: request.roomId,
        author: SYSTEM_AUTHOR,
        parts: [
          {
            type: "data-warning",
            data: {
              level: "warn",
              title: `${resolved.spec.name} could not answer`,
              text: failureLine(live.failure),
            },
          },
        ],
        unreadTabs: [],
      })
      return
    }
    await options.roomLog.append({
      roomId: request.roomId,
      author: resolved.spec.id,
      parts: [...parts],
      unreadTabs: await options.tabIds(request.roomId),
      ...(request.threadRoot === undefined ? {} : { threadRoot: request.threadRoot }),
      ...(span === undefined ? {} : { turn: span }),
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

  return { run, open }
}

/** A promise that resolves after `ms`, for the turn loop's look at the parked calls (§5). */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** One readable line for a run that ended without an answer (§5): the engine's reason, then its detail. */
function failureLine(failure: { reason: string; detail?: string }): string {
  const reasons: Record<string, string> = {
    model_error: "The model provider returned an error",
    no_model: "No model is available for this duck",
    turn_limit: "The turn reached its limit of tool rounds",
    interrupted: "The turn was interrupted",
    restart_limit: "The turn was cut off too many times",
    nothing_to_answer: "There was nothing to answer",
  }
  const lead = reasons[failure.reason] ?? `The turn ended (${failure.reason})`
  return failure.detail === undefined ? `${lead}.` : `${lead}: ${failure.detail}`
}

/**
 * Whether a failed run is worth offering again (§5): the provider answered with a status that often
 * clears by itself. An out-of-credits 402 or a missing model does not, so those are reported at once.
 */
export function isPassingProviderError(failure: { reason: string; detail?: string }): boolean {
  if (failure.reason !== "model_error") return false
  const status = /^\s*(\d{3})\b/.exec(failure.detail ?? "")?.[1]
  return (
    status === "401" || status === "408" || status === "429" || status?.startsWith("5") === true
  )
}

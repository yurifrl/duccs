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
}

export interface TurnReport {
  outcome: TurnOutcome
  /** What the duck said, in the order it said it. */
  parts: MessagePart[]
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
    queue.offer(resolved.conversationId, async () => {
      settle(await execute(request, spec, resolved))
    })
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
      const held = waits.held(resolved.conversationId).length
      const outcome: TurnOutcome = { status: held > 0 ? "parked" : "ok", tokens: 0, costUsd: 0 }
      return { outcome, parts, wakes: await settleHook(spec, outcome) }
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
      return { outcome, parts: [], wakes: await settleHook(spec, outcome) }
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

    const before = await engine.reader.entries(conversationId)
    const cursor = before.at(-1)?.id
    await engine.submit(conversationId, request.instruction, request.ref)
    await drive(conversationId, resolved.spec)
    return partsSince(await engine.reader.entries(conversationId, { after: cursor }))
  }

  /** Drives one admitted turn until nothing in it can run any more. */
  async function drive(conversationId: string, spec: DuckSpec): Promise<void> {
    const maxRounds = spec.limits.maxTurns
    for (let round = 0; round < maxRounds; round += 1) {
      await pipeline.drain(conversationId)
      await engine.reader.idle(conversationId)
      if ((await engine.reader.pending(conversationId)).length === 0) return
    }
    throw new Error(`the turn exceeded ${maxRounds} rounds`)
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
    if (parts.length === 0) return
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

/** The parts a turn added: text entries and tool results, in transcript order (§5). */
export function partsSince(entries: readonly ConversationEntry[]): MessagePart[] {
  const parts: MessagePart[] = []
  for (const entry of entries) {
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

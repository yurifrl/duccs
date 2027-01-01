import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"

import {
  CommandError,
  DRIVE_POLL_MS,
  type ProtectedTurn,
  TextPartSchema,
  type TransientDriver,
  type TransientEngine,
  type WakeEvent,
  PROVIDER_RETRIES,
  PROVIDER_RETRY_PAUSE_MS,
  type DuckDriver,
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
  PASS_TO_MODEL,
  type PromptSection,
  partsOf,
  type RoomKind,
  type TurnOutcome,
  type WakeRequest,
  SYSTEM_AUTHOR,
} from "@duck/contracts"

import type { WaitTable } from "../engine/waits"
import type { HookBus } from "../hooks/bus"
import { describeError, type Logger } from "../log"
import type { DeliveryTarget, RoomLog } from "../rooms/log"
import type { DocumentStore } from "../storage/documents"
import type { TurnClock, TurnTimings } from "./clock"
import type { DebugTrace } from "../debug/trace"
import { type TurnRef, turnEngine } from "./parts"
import { turnInput } from "./input"
import type { DropReason, QueuedTurn, TurnQueue } from "./queue"
import type { DuckRegistry } from "./registry"
import { conversationFor, type DuckCatalog, parseConversation, type ResolvedDuck, resolveDuck } from "./resolve"
import { spokenParts } from "./prompt"
import { toolAvailable, type ToolPipeline } from "./tool-pipeline"

/**
 * One duck's turn (§3, §4, §5). The session resolves the spec, assembles the
 * prompt, admits the turn to the engine and then drives it: every call the
 * engine parks runs through the tool pipeline, until the conversation has
 * nothing left to run. A code duck never reaches the engine — its driver returns
 * the parts, and the core commits them as the duck's message.
 *
 * Admission comes before resolution so pending work cannot hold an obsolete prompt.
 */

/** What a turn says to its duck, as a driver and the engine are handed it. */
export type TurnContent = Pick<DuckInput, "instruction" | "digest" | "pictures">

export interface TurnRequest {
  roomId: string
  duckId: string
  /**
   * The wake's or the routine's instruction, the turn's input (§4). A builder answers with what this
   * duck may be told (`turnInput`); a given string is held to the blind rule by the session.
   */
  instruction: string | ((spec: DuckSpec, omitPath?: string) => Promise<TurnContent>)
  /** What goes with a given string; a builder answers with its own. */
  digest?: string
  pictures?: DuckInput["pictures"]
  origin?: WakeEvent
  lane?: QueuedTurn["lane"]
  before?: (spec: DuckSpec) => Promise<boolean>
  authorize?: (spec: DuckSpec) => Promise<void>
  protectedTurn?: ProtectedTurn
  answerTo?: DeliveryTarget
  logEpoch?: number
  /** The engine's request id for this turn, derived from the event and the duck (§4). */
  ref: string
  /** Set when the turn answers a message (§6). */
  threadRoot?: string
  /** The spec, for a duck the library does not hold: the channel's own agent, derived from its channel. */
  spec?: () => Promise<DuckSpec | undefined>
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

type StopReason = DropReason | "revoked" | "blocked" | "failed"

export interface TurnReport {
  stop?: StopReason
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
  /** Why the turn failed, when the channel holds nothing that says so. */
  unreported?: string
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
  paths?: Pick<ProjectPaths, "dataDir" | "rooms" | "ducks" | "skills">
  /** One room's unread marks, the chat's and each tab's, which a duck's message raises (§1, §4). */
  markIds: (roomId: string) => Promise<string[]>
  /** One room's kind, which picks the reply rules of the ducks that answer in it (§4). */
  roomKind: (roomId: string) => Promise<RoomKind>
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
    const [kind, memories] = await Promise.all([options.roomKind(roomId), readMemories(spec.id)])
    return resolveDuck(spec, {
      roomId,
      kind,
      catalog: options.catalog,
      defaultModel: options.defaultModel,
      memories,
      paths: options.paths,
      addSections: (sections) => addHookSections(spec, sections),
    })
  }

  function harness(resolved: ResolvedDuck, held: { turn: TurnRef; slot: number }) {
    return {
      system: resolved.system,
      tools: resolved.tools.filter((tool) => toolAvailable(tool, held.turn, resolved.spec)).map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
      model: resolved.model,
      call: (request: Parameters<HarnessTurn["call"]>[0]) =>
        pipeline.direct(
          { ...request, conversationId: resolved.conversationId },
          held.turn,
          () => held.slot++,
        ),
    }
  }

  async function open(input: DuckInput): Promise<HarnessTurn> {
    const resolved = await resolveFor(input.spec, input.roomId)
    resolved.conversationId = input.conversationId
    // A driver opened outside a running turn (a test, a probe) still gets a turn of its own.
    const held = driverTurns.get(input.conversationId) ?? { turn: { id: randomUUID() }, slot: 0 }
    if (held.turn.transient) throw new CommandError("forbidden", "Use the supplied private harness.")
    const { roomId, duckId } = parseConversation(input.conversationId)
    return {
      ...harness(resolved, held),
      mounts: resolved.mounts,
      say: (part) =>
        pipeline.say({ roomId, duckId, turnId: held.turn.id, slot: held.slot++, part }),
    }
  }

  /** Admission is synchronous. The spec, grants, prompt and input all resolve after dequeue. */
  async function run(request: TurnRequest): Promise<TurnReport> {
    const { roomId, duckId, protectedTurn, answerTo } = request
    const conversationId = request.scratch?.conversationId ?? conversationFor(roomId, duckId)
    const report = Promise.withResolvers<TurnReport>()
    // A turn can fail before its spec is read, and the duck is then known by its id alone.
    let name = duckId
    const stopped = (reason: StopReason, error?: unknown): TurnReport => ({
      stop: reason,
      ...(reason === "failed" && { unreported: messageOf(error) }),
      outcome: { status: reason === "failed" ? "error" : "interrupted", tokens: 0, costUsd: 0 },
      parts: [], wakes: [], timings: {}, promptChars: 0, inputChars: 0,
    })

    queue.offer(
      { roomId, conversationId, lane: request.lane, signal: protectedTurn?.signal },
      async (signal) => {
        const lifetime = new AbortController()
        let transient: TransientEngine | undefined
        let privateDriver: DuckDriver | undefined
        try {
          const spec = request.scratch?.spec ?? await (request.spec ?? (() => options.registry.get(duckId)))()
          if (!spec) throw new CommandError("revoked", "The duck is no longer available.")
          name = spec.name
          const active = AbortSignal.any([signal, lifetime.signal, AbortSignal.timeout(spec.limits.turnTimeoutMs)])
          const authorize = async () => {
            active.throwIfAborted()
            const live = request.scratch?.spec ?? await (request.spec ?? (() => options.registry.get(duckId)))()
            if (!live || !isDeepStrictEqual(live, spec)) {
              throw new CommandError("revoked", "This duck changed during its turn.")
            }
            await request.authorize?.(live)
            if (protectedTurn) {
              if (live.blind || request.scratch) throw new CommandError("revoked", "Private context denied.")
              if (privateDriver && options.catalog.drivers[privateDriver.id] !== privateDriver) {
                throw new CommandError("revoked", "The active driver changed.")
              }
              await protectedTurn.authorize(live)
            }
            active.throwIfAborted()
          }
          await authorize()
          if (request.before && !await request.before(spec)) {
            report.resolve(stopped("blocked"))
            return
          }
          const resolved = await resolveFor(spec, roomId)
          resolved.conversationId = conversationId
          if (protectedTurn) {
            if (resolved.driver === MODEL_DRIVER_ID) transient = await engine.transient?.()
            else privateDriver = resolved.driver
            if (!transient && !privateDriver?.transient) {
              throw new CommandError("unavailable", "This driver cannot isolate a private turn.")
            }
          }
          const turn: TurnRef = {
            id: randomUUID(), signal: active, authorize,
            transient: protectedTurn ? transient ?? "driver" : undefined,
            origin: request.scratch ? undefined : request.origin,
            replay: request.scratch ? true : undefined,
            actions: answerTo?.actions,
          }
          report.resolve(await execute(request, spec, resolved, turn))
        } catch (error) {
          report.resolve(stopped(reasonFor(error, signal, protectedTurn?.signal), error))
        } finally {
          lifetime.abort()
          spans.delete(conversationId)
          if (transient) {
            for (const parked of waits.held(conversationId)) waits.take(conversationId, parked.callId)
            await transient.close()
          }
        }
      },
      (reason) => report.resolve(stopped(protectedTurn?.signal.aborted ? "revoked" : reason)),
    )
    try {
      const result = await report.promise
      if (answerTo) {
        if (result.parts.length === 0) await options.roomLog.settle(roomId, answerTo, result.stop ?? "silent")
      } else if (result.unreported !== undefined && !request.scratch && !protectedTurn) {
        // With no message to mark, only the channel can tell a duck that failed from a quiet one (§5).
        await warnNoAnswer(request, name, result.unreported).catch((error) => {
          log.warn("ducks", "the room could not be told a turn failed", { duckId, roomId, error: describeError(error) })
        })
      }
      return result
    } finally {
      protectedTurn?.release()
    }
  }

  function reasonFor(error: unknown, signal?: AbortSignal, protectedSignal?: AbortSignal): StopReason {
    if (protectedSignal?.aborted) return "revoked"
    if (signal?.aborted) return "interrupted"
    if (error instanceof CommandError && ["revoked", "stale", "forbidden", "expired"].includes(error.code)) {
      return "revoked"
    }
    return "failed"
  }

  /** Only the final submission sees the excerpt. A retry always rechecks its own live inputs. */
  async function contentOf(request: TurnRequest, spec: DuckSpec, turn: TurnRef): Promise<TurnContent> {
    await turn.authorize?.()
    const capture = await request.protectedTurn?.instruction(turn.id, turn.signal)
    const { instruction } = request
    const given = typeof instruction === "string"
    const content = given
      ? { instruction, digest: request.digest ?? "", pictures: request.pictures ?? [] }
      : await instruction(spec, capture?.path)
    await turn.authorize?.()
    if (spec.blind) {
      if (!given) return { ...content, digest: "" }
      const event = request.origin ?? {
        kind: "call" as const, id: request.ref, roomId: request.roomId, duckId: spec.id, input: "",
      }
      // It is told only that something matched, so a picture would say more than its words do.
      return { instruction: turnInput(spec, event), digest: "", pictures: [] }
    }
    if (!capture) return content
    return { ...content, instruction: [content.digest, content.instruction, capture.text].filter(Boolean).join("\n\n") }
  }

  /** One turn's body: never throws, so a failed turn still reports and settles. */
  async function execute(
    request: TurnRequest,
    spec: DuckSpec,
    resolved: ResolvedDuck,
    turn: TurnRef,
  ): Promise<TurnReport> {
    /** A replay runs in a scratch conversation: nothing it says reaches the room (§8). */
    const scratch = request.scratch !== undefined
    /** The model turn this run opened: its edges bracket the whole turn (§11). */
    const edge = (state: "started" | "settled", outcome?: TurnOutcome): void => {
      if (scratch) return
      options.onTurn?.({
        roomId: request.roomId,
        duckId: spec.id,
        turnId: turn.id,
        state,
        ...(outcome === undefined ? {} : { outcome }),
      })
    }
    /** Whether what this turn had to say has reached the channel. */
    let posted = false
    try {
      if (!scratch) options.trace?.note(resolved.conversationId, "core", "turn started")
      edge("started")
      const answered = resolved.driver === MODEL_DRIVER_ID
        ? await runModelTurn(request, resolved, turn)
        : await runDriver(request, spec, resolved, turn)
      // A code driver that decided the turn needs a model hands it on (§3).
      const written = answered === PASS_TO_MODEL ? await runModelTurn(request, resolved, turn) : answered
      await turn.authorize?.()
      // A duck that read the message and chose to stay silent posts nothing, and that is not
      // a turn that failed to answer: the room is told nothing either way.
      const parts = spokenParts(written)
      const silent = written.length > 0 && parts.length === 0
      if (!scratch && !silent) await postParts(request, resolved, parts, resolved.conversationId, turn)
      posted = true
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
        // A replay posts nothing, so its result carries what the posted message would have.
        parts: scratch ? withCutOffNote(parts, turn.cutOff) : parts,
        wakes: scratch ? [] : await settleHook(spec, outcome, turn.origin),
        timings: options.clock?.take(resolved.conversationId) ?? {},
        promptChars: resolved.system.length,
        inputChars: typeof request.instruction === "string" ? request.instruction.length : 0,
      }
    } catch (error) {
      const outcome: TurnOutcome = {
        status: "error",
        tokens: 0,
        costUsd: 0,
        error: turn.transient ? "Private turn ended without an answer." : describeError(error),
      }
      if (!scratch) options.trace?.note(resolved.conversationId, "error", `turn failed · ${outcome.error ?? "unknown error"}`)
      edge("settled", outcome)
      log.error("ducks", "a turn failed", {
        duckId: spec.id,
        roomId: request.roomId,
        error: outcome.error,
      })
      const stop = reasonFor(error, turn.signal, request.protectedTurn?.signal)
      return {
        outcome,
        stop,
        ...(stop === "failed" && !posted && { unreported: messageOf(error) }),
        parts: [],
        wakes: scratch ? [] : await settleHook(spec, outcome, turn.origin),
        timings: options.clock?.take(resolved.conversationId) ?? {},
        promptChars: resolved.system.length,
        inputChars: typeof request.instruction === "string" ? request.instruction.length : 0,
      }
    }
  }

  /** A model duck: the engine runs the turn, and the core answers its calls. */
  async function runModelTurn(
    request: TurnRequest,
    resolved: ResolvedDuck,
    turn: TurnRef,
  ): Promise<MessagePart[]> {
    const engine = turnEngine(turn, options.engine)
    const model = resolved.model ?? options.defaultModel
    if (model === undefined) {
      throw new Error(`duck "${resolved.spec.id}" has no model and the app default is unset`)
    }
    const conversationId = resolved.conversationId
    await engine.configure(conversationId, {
      system: resolved.system,
      tools: resolved.tools.filter((tool) => toolAvailable(tool, turn, resolved.spec)),
      model,
    })

    const before = await engine.reader.entries(conversationId)
    const cursor = before.at(-1)?.id
    turn.cursor = cursor
    if (request.scratch === undefined) {
      options.trace?.note(
        conversationId,
        "engine",
        `submitted to engine · ${model.provider}/${model.model}${model.thinking === undefined ? "" : ` · thinking ${model.thinking}`}`,
      )
    }
    const submit = async (ref: string) => {
      const { instruction, pictures } = await contentOf(request, resolved.spec, turn)
      await engine.submit(conversationId, { text: instruction, pictures }, ref)
    }
    await submit(request.ref)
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
        ...(turn.transient ? {} : { detail: failure.detail }),
      })
      if (request.scratch === undefined && !turn.transient) {
        options.trace?.note(
          conversationId,
          "provider",
          `provider refused the turn (${failure.reason}${failure.detail === undefined ? "" : `: ${failure.detail}`}) — retry ${attempt}`,
        )
      }
      await pause(PROVIDER_RETRY_PAUSE_MS * attempt)
      await submit(`${request.ref}#retry${attempt}`)
      await drive(conversationId, resolved.spec, turn)
    }
    const after = await engine.reader.entries(
      conversationId,
      cursor === undefined ? {} : { after: cursor },
    )
    turn.cutOff = after.findLast((entry) => entry.kind === "assistant")?.cutOff
    if (turn.transient) {
      const final = after.at(-1)
      // Only the final assistant text is a publication. Intermediate tool data stays private.
      const answer = final?.kind === "assistant" && !final.calls?.length && final.content.trim()
        ? final.content : undefined
      // An answer someone is waiting for keeps what was written before a cut. Half a suggestion is
      // not one to publish, and a cut with nothing written is a failed turn either way.
      const suggestion = typeof request.lane === "object"
      const spoiled = turn.cutOff && (suggestion || answer === undefined)
      if (spoiled || (await engine.reader.live(conversationId)).failure) throw new Error("Private turn failed.")
      return answer === undefined ? [] : [{ type: "text", text: answer }]
    }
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
    const engine = turnEngine(turn, options.engine)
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
      turn.signal?.throwIfAborted()
      if (!turn.transient) await markFirstSteps(conversationId)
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
    turn: TurnRef,
  ): Promise<MessagePart[] | typeof PASS_TO_MODEL> {
    if (resolved.driver === MODEL_DRIVER_ID) throw new Error("a model duck has no code driver")
    const held = { turn, slot: 0 }
    driverTurns.set(resolved.conversationId, held)
    try {
      const input = async (): Promise<DuckInput> => ({
        spec,
        roomId: request.roomId,
        conversationId: resolved.conversationId,
        ...await contentOf(request, spec, turn),
        blind: spec.blind,
      })
      if (!turn.transient) return await resolved.driver.run(await input())
      if (!resolved.driver.transient || !turn.signal) throw new Error("Private driver unavailable.")
      await turn.authorize?.()
      // The harness expires before close, even for a driver that retains a reference or
      // only stops its loop when close is called. A late factory must also release its session.
      const lifetime = new AbortController()
      const signal = AbortSignal.any([turn.signal, lifetime.signal])
      const scoped = { ...held, turn: { ...turn, signal } }
      const interrupted = Promise.withResolvers<never>()
      const cancel = () => interrupted.reject(signal.reason)
      let session: TransientDriver | undefined
      signal.throwIfAborted()
      signal.addEventListener("abort", cancel, { once: true })
      try {
        const opened = resolved.driver.transient({ ...harness(resolved, scoped), signal })
        const run = opened.then(async (driver) => {
          if (signal.aborted) {
            await driver.close()
            throw signal.reason
          }
          session = driver
          const content = await input()
          signal.throwIfAborted()
          return driver.run(content)
        })
        const parts = await Promise.race([run, interrupted.promise])
        // A private turn stays with the driver that isolates it: it cannot be handed to the model.
        if (parts === PASS_TO_MODEL) throw new Error("A private turn cannot be handed to the model.")
        return parts.flatMap((part) => TextPartSchema.safeParse(part).data ?? [])
      } finally {
        signal.removeEventListener("abort", cancel)
        lifetime.abort()
        await session?.close()
      }
    } finally {
      driverTurns.delete(resolved.conversationId)
    }
  }

  /** The channel is told why a duck gave no answer, in the system's voice (§5). */
  async function warnNoAnswer(request: TurnRequest, name: string, reason: string): Promise<void> {
    await options.roomLog.append({
      roomId: request.roomId,
      author: SYSTEM_AUTHOR,
      logEpoch: request.logEpoch,
      threadRoot: request.threadRoot,
      parts: [{ type: "data-warning", data: { level: "warn", title: `${name} could not answer`, text: reason } }],
      unreadMarks: [],
    })
  }

  async function postParts(
    request: TurnRequest,
    resolved: ResolvedDuck,
    parts: readonly MessagePart[],
    conversationId: string,
    turn: TurnRef,
  ): Promise<void> {
    // The span of the conversation this turn wrote, so the message can show how it was written (§8).
    const span = spans.get(conversationId)
    spans.delete(conversationId)
    if (parts.length === 0) {
      // A turn that produced nothing must not look like one that was never offered (§5).
      // The engine keeps why a run ended without an answer; the room is told, so a duck that went
      // quiet because its provider refused is not mistaken for one that had nothing to say.
      if (request.protectedTurn) return
      const live =
        resolved.driver === MODEL_DRIVER_ID ? await engine.reader.live(conversationId) : undefined
      const failure = turn.cutOff ? { reason: "output_limit" } : live?.failure
      log.warn("ducks", "a turn ended without a single part", {
        duckId: resolved.spec.id,
        roomId: request.roomId,
        ref: request.ref,
        ...(failure === undefined ? {} : { failure }),
      })
      if (failure === undefined) return
      if (request.answerTo) throw new Error(failureLine(failure))
      await warnNoAnswer(request, resolved.spec.name, failureLine(failure))
      return
    }
    await options.roomLog.append({
      roomId: request.roomId,
      author: resolved.spec.id,
      logEpoch: request.logEpoch,
      answerTo: request.answerTo,
      parts: withCutOffNote(parts, turn.cutOff),
      unreadMarks: await options.markIds(request.roomId),
      authorize: turn.authorize,
      ...(request.threadRoot === undefined ? {} : { threadRoot: request.threadRoot }),
      ...(span === undefined ? {} : { turn: span }),
    })
  }

  async function settleHook(spec: DuckSpec, outcome: TurnOutcome, event?: WakeEvent): Promise<WakeRequest[]> {
    const draft = await hooks.emit("duck.turn.settled", {
      duck: spec,
      event,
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

/** An error as the channel shows it: what it says, without the stack a log keeps. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** What was written before a cut is worth reading, but not as though it were the whole answer (§5). */
function withCutOffNote(parts: readonly MessagePart[], cutOff: boolean | undefined): MessagePart[] {
  if (!cutOff) return [...parts]
  const text = failureLine({ reason: "output_limit" })
  return [...parts, { type: "data-warning", data: { level: "warn", title: "Reply cut off", text } }]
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
    output_limit: "The model reached its output limit before it finished",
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

import {
  type CommitUnit,
  type CoreServices,
  type DocumentWrite,
  type DuckSpec,
  type Engine,
  type MessagePart,
  type ParkedCall,
  partsOf,
  type Tool,
  type ToolResult,
} from "@duck/contracts"

import { isDeepStrictEqual } from "node:util"
import type { DebugTrace } from "../debug/trace"
import type { WaitTable } from "../engine/waits"
import type { HookBus } from "../hooks/bus"
import { describeError, type Logger } from "../log"
import { type LivePart, type TurnRef, turnEngine } from "./parts"
import { type DuckGrant, parseConversation } from "./resolve"

/**
 * The tool pipeline (§5). Every call the engine parks is run here, once:
 *
 * 1. `tool.before` may rewrite the arguments or park the call.
 * 2. The arguments are validated against the tool's own schema; a call that does
 *    not fit is answered with the validation message instead of running.
 * 3. The tool runs, streaming parts through `progress` while the turn is live.
 * 4. `tool.after` may rewrite the output or the part.
 * 5. The result commits with its part and whatever documents the tool wrote, in
 *    one `CommitUnit`, which the engine also delivers to the waiting call.
 *
 * A tool that returns `park` writes nothing: its wait is held until the answer
 * arrives, and `answer` signals it. There is no permission step anywhere.
 */

/** Advertise exactly the calls that can run, including a tool-free automatic suggestion. */
export function toolAvailable(tool: Pick<Tool, "protected">, turn: TurnRef, spec: DuckSpec): boolean {
  if (!tool.protected) return !turn.transient
  return !!turn.transient && !turn.replay && !!turn.origin && !spec.blind
}

/** What a call's conversation resolves to: the duck that made it and what it may reach. */
export interface ToolOwner {
  spec: DuckSpec
  mounts: Record<string, string>
  /** The tool names this duck holds, as its own grants resolved them (§3, §5). */
  holds: ReadonlySet<string>
  /**
   * The config of the capability that granted a tool: the duck's own grant, not
   * the app's defaults, so a tool reads what this duck configured (§3, §5).
   */
  config: (toolName: string) => unknown
  grant?: (toolName: string) => DuckGrant | undefined
}
/**
 * A tool that writes documents (a surface version, say) returns them beside its
 * result, so the pipeline commits the part and the write together (§5, §12).
 */
export interface ToolResultWithWrites extends ToolResult {
  documents?: DocumentWrite[]
}

export interface ToolPipelineOptions {
  engine: Engine
  hooks: HookBus
  log: Logger
  /** The services the tool's own plugin was handed, by tool name (§2, §5). */
  services(toolName: string): CoreServices
  /** Every tool the installed plugins registered, by the name the model calls (§5). */
  tools: () => ReadonlyMap<string, Tool>
  waits: WaitTable
  owner(conversationId: string): Promise<ToolOwner | undefined>
  /**
   * The writes that publish the drafts this conversation made, committed with
   * the call's result (§6 step 4). Empty when the call drafted nothing.
   */
  promotes(conversationId: string): Promise<DocumentWrite[]>
  /** Drops the drafts one failed call wrote, so nothing it built is published (§6). */
  discards(conversationId: string): Promise<void>
  /** Streams a part into the room while the turn still runs (§5, §11). */
  progress(live: LivePart): void
  /** Writes the documents a directly answered call produced (§5, §12). */
  write(writes: DocumentWrite[]): Promise<void>
  /** The recent lines of each conversation's trace, for the debug views (§8). */
  trace?: DebugTrace
}

/** One call to run: what the engine parked, or what a driver's own loop asked for. */
export interface CallRequest {
  conversationId: string
  callId: string
  name: string
  args: unknown
}

/** What a directly answered call hands back: the model's text, and the room's part. */
export interface DirectAnswer {
  output: string
  part?: MessagePart
  /** Set when the call did not run or the tool failed, so the driver can mark the result an error. */
  failed?: boolean
}

type Performed =
  | { kind: "failed"; output: string }
  | { kind: "held"; until?: number }
  | { kind: "done"; result: ToolResultWithWrites; stream: (part: MessagePart) => void; authorize: () => Promise<void> }

/** The wait reference of a call no engine task holds: its answer resolves a promise instead. */
const DIRECT_WAIT = { taskId: "direct", key: "direct" } as const

/** An answer as a directly answered call reads it: a tool result, or bare text. */
function answerOf(value: unknown): DirectAnswer {
  if (typeof value === "object" && value !== null && "output" in value) {
    const { output, part } = value as { output: unknown; part?: MessagePart }
    return { output: String(output), ...(part === undefined ? {} : { part }) }
  }
  return { output: typeof value === "string" ? value : JSON.stringify(value) }
}

export interface ToolPipeline {
  /** Runs every call the engine has parked for one turn and no wait is held for yet, in order; answers how many ran (§5). */
  drain(conversationId: string, turn: TurnRef): Promise<number>
  /** Answers a parked call; `false` when nothing was waiting on it (§5). */
  answer(conversationId: string, callId: string, value: unknown): Promise<boolean>
  /** Runs one call for a driver with its own agent loop, and hands the answer back (§3, §5). */
  direct(call: CallRequest, turn: TurnRef, nextSlot: () => number): Promise<DirectAnswer>  /** Shows one part in the room while a turn still runs (§5, §11). */
  say(live: LivePart): void
}

export function createToolPipeline(options: ToolPipelineOptions): ToolPipeline {
  const { engine, hooks, log, waits } = options

  /** How many parts the turn has written, which is the slot the next one keeps (§11). */
  async function slotOf(conversationId: string, turn: TurnRef): Promise<number> {
    const options = turn.cursor === undefined ? {} : { after: turn.cursor }
    const entries = await turnEngine(turn, engine).reader.entries(conversationId, options)
    return partsOf(entries, options).length
  }

  /**
   * Steps 1 to 4 for one call, whoever asked for it: the engine's parked call or a driver that runs
   * its own agent loop. What happens to the outcome — a commit through the engine, or an answer
   * handed straight back — is the caller's.
   */
  async function perform(call: CallRequest, turn: TurnRef, nextSlot: () => number): Promise<Performed> {
    turn.signal?.throwIfAborted()
    await turn.authorize?.()
    const owner = await options.owner(call.conversationId)
    if (owner === undefined) {
      return { kind: "failed", output: `No duck runs in conversation ${call.conversationId}.` }
    }
    const { roomId, duckId } = parseConversation(call.conversationId)

    const tool = options.tools().get(call.name)
    const privateTurn = turn.transient !== undefined
    if (!toolAvailable(tool ?? {}, turn, owner.spec)) {
      return { kind: "failed", output: "This tool is unavailable for this turn." }
    }
    if (tool === undefined) {
      return { kind: "failed", output: `There is no tool named "${call.name}" in this build.` }
    }
    // The tool table holds every tool the build registered; a duck answers only for the
    // ones its own capabilities granted it, so a name it never held reaches nothing (§3, §5).
    if (!owner.holds.has(call.name)) {
      return {
        kind: "failed",
        output: `The duck does not hold a tool named "${call.name}": none of its capabilities grants it.`,
      }
    }

    const grant = owner.grant?.(call.name)
    const config = grant ? grant.config : owner.config(call.name)
    // A grant can be replaced while a hook, a plugin or a remote reader has control.
    const authorize = async () => {
      turn.signal?.throwIfAborted()
      await turn.authorize?.()
      const live = await options.owner(call.conversationId)
      const current = live?.grant?.(call.name)
      if (!live?.holds.has(call.name) || options.tools().get(call.name) !== tool ||
          current?.capability !== grant?.capability ||
          !isDeepStrictEqual(current ? current.config : live.config(call.name), config)) {
        throw new Error("Tool permission changed during the turn.")
      }
    }
    const before = privateTurn ? {} : await hooks.emit("tool.before", {
      name: call.name,
      args: call.args,
      duck: owner.spec,
    })
    if (before.wait !== undefined) {
      return { kind: "held", ...(before.wait.until === undefined ? {} : { until: before.wait.until }) }
    }

    const args = before.args === undefined ? call.args : before.args
    const validated = tool.parameters.safeParse(args)
    if (!validated.success) {
      return {
        kind: "failed",
        output: privateTurn ? "Invalid private tool input." : `The call's arguments are not valid for "${call.name}": ${validated.error.message}`,
      }
    }
    const stream = (part: MessagePart): void => {
      if (privateTurn || turn.signal?.aborted) return
      options.progress({
        roomId,
        duckId,
        turnId: turn.id,
        slot: nextSlot(),
        part,
        ...(turn.replay === true ? { replay: true } : {}),
      })
    }
    let result: ToolResultWithWrites
    await authorize()
    try {
      result = await tool.execute(validated.data, {
        roomId,
        duckId,
        conversationId: call.conversationId,
        callId: call.callId,
        mounts: owner.mounts,
        config,
        capabilityId: grant?.capability.id,
        turnId: turn.id,
        signal: turn.signal,
        origin: turn.replay || owner.spec.blind ? undefined : turn.origin,
        protected: privateTurn,
        progress: stream,
        services: options.services(call.name),
      })
    } catch (error) {
      if (privateTurn) {
        turn.actions?.push({ name: tool.name, outcome: turn.signal?.aborted ? "revoked" : "failed" })
        return { kind: "failed", output: "Private request failed." }
      }
      log.error("tools", "a tool threw and its call is answered with the failure", {
        tool: call.name,
        callId: call.callId,
        error: describeError(error),
      })
      return { kind: "failed", output: `The tool "${call.name}" failed: ${describeError(error)}` }
    }

    try {
      await authorize()
    } catch (error) {
      turn.actions?.push({ name: tool.name, outcome: "revoked" })
      throw error
    }
    if (privateTurn) {
      // The model alone sees the answer. Explicit publication goes through the room log.
      turn.actions?.push({ name: tool.name, outcome: "ok" })
      return { kind: "done", stream, authorize, result: { output: result.output, park: result.park } }
    }
    const after = await hooks.emit("tool.after", {
      call: { id: call.callId, name: call.name, args },
      result,
    })
    return {
      kind: "done",
      stream,
      authorize,
      result: {
        ...result,
        output: after.output ?? result.output,
        ...(after.part === undefined ? {} : { part: after.part }),
      },
    }
  }

  async function runOne(call: ParkedCall, turn: TurnRef): Promise<void> {
    const startedAt = Date.now()
    if (!turn.transient) options.trace?.note(call.conversationId, "tool", `${call.name} started`)
    let slot = await slotOf(call.conversationId, turn)
    const performed = await perform(call, turn, () => slot++)
    if (performed.kind === "failed") {
      if (!turn.transient) options.trace?.note(call.conversationId, "error", `${call.name} failed · ${performed.output}`)
      await settle(call, performed.output, turn)
      return
    }
    const current = turnEngine(turn, engine)
    const held = {
      conversationId: call.conversationId, callId: call.callId, wait: call.wait,
      authorize: performed.kind === "done" ? performed.authorize : turn.authorize,
      signal: (value: unknown) => current.signal(call.wait, value),
    }
    if (performed.kind === "held") {
      options.trace?.note(
        call.conversationId,
        "tool",
        `${call.name} held${performed.until === undefined ? "" : ` until ${new Date(performed.until).toISOString()}`}`,
      )
      waits.park({ ...held, ...(performed.until === undefined ? {} : { until: performed.until }) })
      return
    }
    const { result, stream } = performed
    if (result.park !== undefined) {
      if (!turn.transient) options.trace?.note(
        call.conversationId,
        "tool",
        `${call.name} parked${result.park.until === undefined ? "" : ` until ${new Date(result.park.until).toISOString()}`}`,
      )
      waits.park(
        { ...held, ...(result.park.until === undefined ? {} : { until: result.park.until }) },
        result.park.wait,
      )
      return
    }
    const promoted = turn.transient ? [] : await options.promotes(call.conversationId)
    await performed.authorize()
    if (!turn.transient) options.trace?.note(call.conversationId, "tool", `${call.name} done in ${Date.now() - startedAt}ms`)
    await commitResult(call, result, stream, promoted, current)
  }

  /**
   * One call from a driver that runs its own agent loop (§3, §5): the same steps, with the answer
   * handed back instead of committed through the engine. The documents a tool drafted are written
   * before its part is shown, so a version exists by the time the room names it. A call that parks
   * waits here, in memory, for `answer`: such a wait does not outlive the process.
   */
  async function direct(call: CallRequest, turn: TurnRef, nextSlot: () => number): Promise<DirectAnswer> {
    const startedAt = Date.now()
    if (!turn.transient) options.trace?.note(call.conversationId, "tool", `${call.name} started`)
    const performed = await perform(call, turn, nextSlot)
    if (turn.transient) {
      await turn.authorize?.()
      if (performed.kind !== "done" || performed.result.park) return { output: "Private request failed.", failed: true }
      await performed.authorize()
      return { output: performed.result.output }
    }
    if (performed.kind === "failed") {
      options.trace?.note(call.conversationId, "error", `${call.name} failed · ${performed.output}`)
      await options.discards(call.conversationId)
      return { output: performed.output, failed: true }
    }
    const park =
      performed.kind === "held"
        ? { ...(performed.until === undefined ? {} : { until: performed.until }) }
        : performed.result.park
    if (park !== undefined) {
      if (performed.kind === "done" && performed.result.part !== undefined) {
        performed.stream(performed.result.part)
      }
      const asked = performed.kind === "done" ? performed.result.part : undefined
      const answered = await new Promise<DirectAnswer>((resolve) => {
        waits.park(
          {
            conversationId: call.conversationId,
            callId: call.callId,
            wait: DIRECT_WAIT,
            resolve: (value) => resolve(answerOf(value)),
            ...(park.until === undefined ? {} : { until: park.until }),
          },
          "wait" in park ? park.wait : undefined,
        )
      })
      if (performed.kind === "done") await performed.authorize()
      // The part that asked stays in the room beside the answer the model reads.
      return asked === undefined || answered.part !== undefined ? answered : { ...answered, part: asked }
    }
    if (performed.kind !== "done") return { output: "The call is waiting.", failed: true }
    const { result, stream } = performed
    const writes = [...(result.documents ?? []), ...(await options.promotes(call.conversationId))]
    await performed.authorize()
    if (writes.length > 0) await options.write(writes)
    if (result.part !== undefined) stream(result.part)
    options.trace?.note(call.conversationId, "tool", `${call.name} done in ${Date.now() - startedAt}ms`)
    return { output: result.output, ...(result.part === undefined ? {} : { part: result.part }) }
  }

  /**
   * A call that failed leaves no version: the drafts it wrote are dropped, and
   * only the result that says it failed lands (§6 steps 3–4).
   */
  async function settle(call: ParkedCall, output: string, turn: TurnRef): Promise<void> {
    if (!turn.transient) await options.discards(call.conversationId)
    await turn.authorize?.()
    await commitResult(call, { output }, undefined, [], turnEngine(turn, engine))
  }

  async function commitResult(
    call: ParkedCall,
    result: ToolResultWithWrites,
    stream: ((part: MessagePart) => void) | undefined,
    promoted: DocumentWrite[],
    engine: Engine,
  ): Promise<void> {
    // The drafts this call wrote are promoted by the result's commit, so a
    // version never lands without the call that made it (§5 step 4, §6 step 4).
    const documents = [...(result.documents ?? []), ...promoted]
    const unit: CommitUnit = {
      conversation: call.conversationId,
      entry: {
        kind: "tool-result",
        callId: call.callId,
        content: result.output,
        ...(result.part === undefined ? {} : { part: result.part }),
      },
      ...(documents.length === 0 ? {} : { documents }),
    }
    await engine.commit(unit)
    // A part a tool committed is answer text already written, so the client is
    // handed it now rather than when the turn ends (§6, §11).
    if (result.part !== undefined) stream?.(result.part)
  }

  async function answer(conversationId: string, callId: string, value: unknown): Promise<boolean> {
    const parked = waits.take(conversationId, callId)
    if (parked === undefined) return false
    if (parked.until !== undefined && parked.until <= Date.now()) {
      log.warn("tools", "an answer arrived after the call's deadline and is dropped", {
        callId,
        until: parked.until,
      })
      return false
    }
    await parked.authorize?.()
    if (parked.resolve !== undefined) parked.resolve(value)
    else if (parked.signal) await parked.signal(value)
    else await engine.signal(parked.wait, value)
    return true
  }

  return {
    async drain(conversationId, turn) {
      // A call whose tool already ran and parked on an outside answer stays pending in the engine
      // until that answer is signalled. Running it again would ask the person, or call the other
      // duck, once per poll; only the calls no wait is held for are new work.
      const waiting = new Set(waits.held(conversationId).map((held) => held.callId))
      const calls = (await turnEngine(turn, engine).reader.pending(conversationId)).filter((call) => !waiting.has(call.callId))
      for (const call of calls) await runOne(call, turn)
      return calls.length
    },

    answer,
    direct,
    say: (live) => options.progress(live),
  }
}

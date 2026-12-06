import type {
  CommitUnit,
  CoreServices,
  DocumentWrite,
  DuckSpec,
  Engine,
  MessagePart,
  ParkedCall,
  Tool,
  ToolResult,
} from "@duck/contracts"

import type { WaitTable } from "../engine/waits"
import type { HookBus } from "../hooks/bus"
import { describeError, type Logger } from "../log"
import { parseConversation } from "./resolve"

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

/** What a call's conversation resolves to: the duck that made it and what it may reach. */
export interface ToolOwner {
  spec: DuckSpec
  mounts: Record<string, string>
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
  /** Streams a part into the room while the turn still runs (§5). */
  progress(conversationId: string, part: MessagePart): void
}

export interface ToolPipeline {
  /** Runs every call the engine has parked for one conversation, in order (§5). */
  drain(conversationId: string): Promise<number>
  /** Answers a parked call; `false` when nothing was waiting on it (§5). */
  answer(conversationId: string, callId: string, value: unknown): Promise<boolean>
}

export function createToolPipeline(options: ToolPipelineOptions): ToolPipeline {
  const { engine, hooks, log, waits } = options

  async function runOne(call: ParkedCall): Promise<void> {
    const owner = await options.owner(call.conversationId)
    if (owner === undefined) {
      await settle(call, `No duck runs in conversation ${call.conversationId}.`)
      return
    }

    const tool = options.tools().get(call.name)
    if (tool === undefined) {
      await settle(call, `There is no tool named "${call.name}" in this build.`)
      return
    }

    const before = await hooks.emit("tool.before", {
      name: call.name,
      args: call.args,
      duck: owner.spec,
    })
    if (before.wait !== undefined) {
      waits.park({
        conversationId: call.conversationId,
        callId: call.callId,
        wait: call.wait,
        ...(before.wait.until === undefined ? {} : { until: before.wait.until }),
      })
      return
    }

    const args = before.args === undefined ? call.args : before.args
    const validated = tool.parameters.safeParse(args)
    if (!validated.success) {
      await settle(call, `The call's arguments are not valid for "${call.name}": ${validated.error.message}`)
      return
    }

    const { roomId, duckId } = parseConversation(call.conversationId)
    let result: ToolResultWithWrites
    try {
      result = await tool.execute(validated.data, {
        roomId,
        duckId,
        conversationId: call.conversationId,
        callId: call.callId,
        mounts: owner.mounts,
        progress: (part) => options.progress(call.conversationId, part),
        services: options.services(call.name),
      })
    } catch (error) {
      log.error("tools", "a tool threw and its call is answered with the failure", {
        tool: call.name,
        callId: call.callId,
        error: describeError(error),
      })
      await settle(call, `The tool "${call.name}" failed: ${describeError(error)}`)
      return
    }

    const after = await hooks.emit("tool.after", {
      call: { id: call.callId, name: call.name, args },
      result,
    })
    const settled: ToolResultWithWrites = {
      ...result,
      output: after.output ?? result.output,
      ...(after.part === undefined ? {} : { part: after.part }),
    }

    if (settled.park !== undefined) {
      waits.park(
        {
          conversationId: call.conversationId,
          callId: call.callId,
          wait: call.wait,
          ...(settled.park.until === undefined ? {} : { until: settled.park.until }),
        },
        settled.park.wait,
      )
      return
    }

    await commitResult(call, settled)
  }

  async function settle(call: ParkedCall, output: string): Promise<void> {
    await commitResult(call, { output })
  }

  async function commitResult(call: ParkedCall, result: ToolResultWithWrites): Promise<void> {
    const unit: CommitUnit = {
      conversation: call.conversationId,
      entry: {
        kind: "tool-result",
        callId: call.callId,
        content: result.output,
        ...(result.part === undefined ? {} : { part: result.part }),
      },
      ...(result.documents === undefined ? {} : { documents: result.documents }),
    }
    await engine.commit(unit)
    // A part a tool committed is answer text already written, so the client is
    // handed it now rather than when the turn ends (§6, §11).
    if (result.part !== undefined) options.progress(call.conversationId, result.part)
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
    await engine.signal(parked.wait, value)
    return true
  }

  return {
    async drain(conversationId) {
      const calls = await engine.reader.pending(conversationId)
      for (const call of calls) await runOne(call)
      return calls.length
    },

    answer,
  }
}

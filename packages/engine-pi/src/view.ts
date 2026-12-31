import type { JsonValue } from "@earendil-works/chord/json"
import type { EntryRecord, LiveState, ToolSlot } from "@earendil-works/pi-durable"
import type { Message } from "@earendil-works/pi-ai"

import type { ConversationEntry, DebugEngine, LiveCall, LiveTurn } from "@duck/contracts"

/**
 * Entries the engine keeps for its own bookkeeping (§5). They carry context — the system text, a reset, a compaction
 * summary — and never a room message, so a caller reading the transcript does not see them.
 */
const BOOKKEEPING: Record<string, true> = {
  "pi.system": true,
  "pi.reset": true,
  "pi.compaction": true,
}

/** A stored entry's application-facing body, for the two kinds the engine stores for the core (§5). */
type EntryBody = {
  readonly callId?: string | null
  readonly content?: string
  readonly part?: JsonValue | null
}

/** The text a stored message contributes, whichever role it has (§5). */
function textOf(message: Message | undefined): string {
  if (message === undefined) return ""
  if (message.role === "user" || message.role === "system") {
    const content = message.content
    if (typeof content === "string") return content
    return content.map((block) => (block.type === "text" ? block.text : "")).join("")
  }
  return message.content.map((block) => (block.type === "text" ? block.text : "")).join("")
}

/** One stored entry as a caller reads it (§5), or nothing when it is the engine's own bookkeeping. */
export function entryView(record: EntryRecord): ConversationEntry | undefined {
  if (BOOKKEEPING[record.kind] === true) return undefined
  const message = record.model?.[0]
  const body = record.data as EntryBody | undefined
  if (body !== undefined && (body.content !== undefined || body.part !== undefined)) {
    const kind = record.kind === "duck.tool-result" ? "tool-result" : "message"
    return {
      id: String(record.id),
      kind,
      content: body.content ?? "",
      ...(typeof body.callId === "string" ? { callId: body.callId } : {}),
      ...(body.part === null || body.part === undefined ? {} : { part: body.part }),
    }
  }
  if (message?.role === "toolResult") {
    // `details` is the tool's own JSON channel: the engine stores the room's part there (§5).
    const details = message.details as { readonly part?: unknown } | undefined
    return {
      id: String(record.id),
      kind: "tool-result",
      content: textOf(message),
      callId: message.toolCallId,
      ...(details?.part === undefined ? {} : { part: details.part }),
      ...(message.durationMs === undefined ? {} : { durationMs: message.durationMs }),
    }
  }
  if (message?.role === "user") {
    return { id: String(record.id), kind: "user", content: textOf(message) }
  }
  const blocks = message?.role === "assistant" ? message.content : []
  const thinking = blocks.flatMap((block) => (block.type === "thinking" ? [block.thinking] : [])).join("\n")
  const calls = blocks.flatMap((block) =>
    block.type === "toolCall" ? [{ callId: block.id, name: block.name, args: block.arguments }] : [],
  )
  return {
    id: String(record.id),
    kind: "assistant",
    content: textOf(message),
    ...(thinking === "" ? {} : { thinking }),
    ...(calls.length === 0 ? {} : { calls }),
    // The engine ends a run on a reply cut short as it does on a finished one, so say which it was.
    ...(message?.role === "assistant" && message.stopReason === "length" ? { cutOff: true } : {}),
  }
}

/** The state of one call in the round, from the slot the engine keeps while it runs (§5). */
function callView(slot: ToolSlot): LiveCall {
  return {
    ...(slot.taskId === undefined ? {} : { taskId: String(slot.taskId) }),
    callId: slot.callId,
    name: slot.name,
    state: slot.status,
    ...(slot.output === undefined ? {} : { output: slot.output }),
  }
}

/** What the engine is waiting on or retrying right now, for the debug views (§5). */
export function diagnosticsView(state: LiveState | undefined): DebugEngine {
  if (state === undefined) return { running: false, nestedCalls: 0, compactions: 0 }
  const generation = state.generation
  return {
    running: state.run !== undefined,
    ...(state.run === undefined ? {} : { turns: state.run.turns }),
    ...(generation === undefined ? {} : { generationAttempt: generation.attempt }),
    ...(generation?.retry === undefined
      ? {}
      : { retryAt: generation.retry.at, retryError: generation.retry.error }),
    ...(generation?.deferred === undefined ? {} : { deferredAt: generation.deferred.pollAt }),
    nestedCalls: state.nestedTools?.length ?? 0,
    compactions: state.compactions?.length ?? 0,
    ...(state.compactionFailure === undefined
      ? {}
      : { compactionFailure: state.compactionFailure.error }),
  }
}

/** A running turn as a caller reads it (§5): the growing text and the calls of the round. */
export function liveView(state: LiveState | undefined): LiveTurn {
  if (state === undefined) return { text: "", calls: [], running: false }
  const partial = state.generation?.message
  const text =
    partial === undefined
      ? ""
      : partial.content.map((block) => (block.type === "text" ? block.text : "")).join("")
  return {
    text,
    calls: (state.tools ?? []).map(callView),
    running: state.run !== undefined,
    ...(state.runFailure === undefined
      ? {}
      : {
          failure: {
            reason: state.runFailure.reason,
            ...(state.runFailure.detail === undefined ? {} : { detail: state.runFailure.detail }),
          },
        }),
  }
}

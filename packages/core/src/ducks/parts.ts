import type { Engine, Message, MessagePart, QuerySummary, WakeEvent, WireEvent } from "@duck/contracts"

/**
 * The text a part carries (§6). Only a text part has any; a block, a tool call
 * and a surface reference contribute their label instead, which is what a digest
 * and a duck call's answer quote.
 */

export function partText(part: MessagePart): string {
  if ("text" in part && typeof part.text === "string") return part.text
  return `[${part.type}]`
}

/**
 * One message as one line block, for a digest or an input (§3, §4). Each picture is named, so a duck
 * that is not shown it, and a reader of the history, still know it was there.
 */
export function messageText(message: Message): string {
  const pictures = (message.refs ?? []).flatMap((ref) => (ref.kind === "picture" ? [`[picture: ${ref.name}]`] : []))
  return [...message.parts.map(partText), ...pictures].filter(Boolean).join("\n")
}

/**
 * One part of a turn that is still running, as the wire carries it (§11): the
 * duck it belongs to, the turn, and the slot it will keep in the message the
 * turn posts — so the client replaces that row in place when the message lands.
 */
export type LivePart = Extract<WireEvent, { type: "progress" }>["payload"]

/**
 * The turn a streamed part belongs to (§5): its id, and the transcript entry it
 * starts after — the cursor whose length is the slot the next part keeps.
 */
export interface TurnRef {
  id: string
  cursor?: string
  origin?: WakeEvent
  signal?: AbortSignal
  authorize?: () => Promise<void>
  /** A protected model turn owns an isolated engine. A disposable driver calls the harness directly. */
  transient?: Engine | "driver"
  actions?: QuerySummary[]
  /** Set on a workshop replay, so its streamed parts never land in the room (§8). */
  replay?: boolean
  /** The model reached its output limit while writing the turn's last reply (§5). */
  cutOff?: boolean
}

/** Never fall back to durable storage for a protected driver. */
export function turnEngine(turn: TurnRef, durable: Engine): Engine {
  if (turn.transient === "driver") throw new Error("A disposable driver cannot use the engine.")
  return turn.transient ?? durable
}

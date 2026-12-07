import type { Message, MessagePart, WireEvent } from "@duck/contracts"

/**
 * The text a part carries (§6). Only a text part has any; a block, a tool call
 * and a surface reference contribute their label instead, which is what a digest
 * and a duck call's answer quote.
 */

export function partText(part: MessagePart): string {
  if ("text" in part && typeof part.text === "string") return part.text
  return `[${part.type}]`
}

/** One message as one line block, for a digest or an input (§3, §4). */
export function messageText(message: Message): string {
  return message.parts.map(partText).join("\n")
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
  /** Set on a workshop replay, so its streamed parts never land in the room (§8). */
  replay?: boolean
}

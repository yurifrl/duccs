import type { Message, MessagePart } from "@duck/contracts"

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

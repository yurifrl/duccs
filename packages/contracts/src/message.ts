import { z } from "zod"

import { MessagePartSchema } from "./catalog"
import type { RoomLogLast } from "./documents"
import type { DuckId } from "./duck"
import { MAX_ROOM_LINE_CHARS } from "./limits"
import { MessageRefSchema } from "./part"

export { type MessagePart, MessagePartSchema } from "./catalog"
export {
  type MessageRef,
  MessageRefSchema,
  type TextPart,
  TextPartSchema,
  type ToolPart,
  ToolPartSchema,
} from "./part"

/** The person at the keyboard, whose own messages the room names "you" (§6). */
export const YOU_AUTHOR = "you"

/** One message in a room log (§6). A reply carries `threadRoot`. */
export const MessageSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  author: z.union([z.literal(YOU_AUTHOR), z.string().min(1)]),
  at: z.number().int().nonnegative(),
  parts: z.array(MessagePartSchema),
  threadRoot: z.string().min(1).optional(),
  refs: z.array(MessageRefSchema).optional(),
  /**
   * The turn that wrote the message, as the span of its author's conversation in the engine: the
   * entries after `after` up to `until` (§5). A message no engine turn wrote carries none.
   */
  turn: z.object({ after: z.string().min(1).optional(), until: z.string().min(1) }).optional(),
})
export type Message = z.infer<typeof MessageSchema>

/** The system's own line (§3, §4): a save's edit card, a note no duck wrote. */
export const SYSTEM_AUTHOR = "system"

/** Who wrote a message: you, a duck, or the system itself. */
export type MessageAuthor = typeof YOU_AUTHOR | typeof SYSTEM_AUTHOR | DuckId

/**
 * The one line a room's entry shows for a message (§6): its text, or, with no text, the type name
 * of its first block, or a dash when it carries neither. The line travels in the log index, which
 * every connection holds for every room, so a longer one is cut and marked cut rather than sent
 * whole (§11). The core fills the index with it and the client reads the same line, so the rule
 * is stated once, here.
 */
export function roomLine(message: Message): string {
  const text = message.parts
    // `in` rather than `type === "text"`: a tool part's type is any `tool-…` string, so the
    // union does not narrow on the literal and `part.text` stays possibly absent.
    .flatMap((part) => ("text" in part ? [part.text] : []))
    .join(" ")
    .trim()
  const block = message.parts.find((part) => "data" in part)
  const line = text.length > 0 ? text : (block?.type.replace(/^data-/, "") ?? "—")
  if (line.length <= MAX_ROOM_LINE_CHARS) return line
  // The cut is in code units, and a character outside the basic plane is two of them: cutting
  // between the halves would leave half a character in every connection's index, so the line
  // stops before the pair it would have split (§11).
  const last = line.charCodeAt(MAX_ROOM_LINE_CHARS - 2)
  const cut =
    last >= 0xd800 && last <= 0xdbff ? MAX_ROOM_LINE_CHARS - 2 : MAX_ROOM_LINE_CHARS - 1
  return `${line.slice(0, cut)}…`
}

/**
 * A room's last line as its index records it (§6, §12): the time of the room's newest message,
 * cards included, which a tab's unread mark is compared with, and the line of the newest message
 * a person or duck wrote, which the sidebar shows, named by id so an edit or a removal knows
 * whether it touches that message. A room holding only cards has a time and no line; a room
 * holding nothing has neither.
 */
export function roomLast(messages: readonly Message[]): RoomLogLast | undefined {
  const newest = messages.at(-1)
  if (newest === undefined) return undefined
  const shown = messages.findLast((message) => message.author !== SYSTEM_AUTHOR)
  return shown === undefined
    ? { at: newest.at }
    : { at: newest.at, preview: roomLine(shown), messageId: shown.id }
}

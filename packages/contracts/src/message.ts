import { z } from "zod"

import { type MessagePart, MessagePartSchema } from "./catalog"
import type { RoomLogLast } from "./documents"
import type { DuckId } from "./duck"
import { MAX_ROOM_LINE_CHARS } from "./limits"
import { DuckRefSchema, FileRefSchema, type MessageRef, PictureRefSchema, SurfaceRefSchema } from "./part"
import { PictureTypeSchema } from "./picture"

export { type MessagePart, MessagePartSchema } from "./catalog"

/** A composer can attach files and pictures and address ducks. Published pages are referenced by their producers. */
export const ComposerRefSchema = z.discriminatedUnion("kind", [
  FileRefSchema.strict(), DuckRefSchema.strict(), PictureRefSchema.strict(),
])
export type ComposerRef = z.infer<typeof ComposerRefSchema>

/** A ref as the log keeps it. Only the server pins a file's revision and a picture's type, on first admission. */
export const StoredMessageRefSchema = z.discriminatedUnion("kind", [
  FileRefSchema.extend({ version: z.number().int().positive().optional() }),
  DuckRefSchema,
  SurfaceRefSchema,
  PictureRefSchema.extend({ mediaType: PictureTypeSchema }),
])
export type StoredMessageRef = z.infer<typeof StoredMessageRefSchema>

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

export const LogEpochSchema = z.number().int().nonnegative()

export const DeliveryStatusSchema = z.enum([
  "pending", "replied", "silent", "blocked", "busy", "revoked", "interrupted", "failed",
])
export type DeliveryStatus = z.infer<typeof DeliveryStatusSchema>

/** The complete public record of a protected query. Arguments and answers remain transient. */
export const QuerySummarySchema = z.strictObject({
  name: z.string().min(1),
  outcome: z.enum(["ok", "failed", "revoked"]),
})
export type QuerySummary = z.infer<typeof QuerySummarySchema>

/** A retry compares only stable content. Credentials must never enter the log. */
export async function messageDigest(post: {
  text: string
  refs?: MessageRef[]
  threadRoot?: string
  contextId?: string
}): Promise<string> {
  const content = [post.text, post.refs ?? [], post.threadRoot ?? null, post.contextId ?? null]
  return sha256Text(JSON.stringify(content))
}

export async function sha256Text(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("")
}

/** A receipt belongs to this message's author, room and id. Its digest excludes the ticket. */
const ReceiptSchema = z.strictObject({
  sendId: z.uuid(),
  logEpoch: LogEpochSchema,
  digest: z.string().min(1),
})

export const REVIEW_NEIGHBOR_UNITS = 32
const Fingerprint = z.string().regex(/^[0-9a-f]{64}$/)
const Identity = z.string().min(1).max(1024)
const NeighborLength = z.number().int().min(0).max(REVIEW_NEIGHBOR_UNITS)

/** The public file identity and fingerprint. No selected source or surrounding text is stored. */
export const ReviewAnchorSchema = z.strictObject({
  roomId: Identity,
  workspaceId: Identity,
  fileId: Identity,
  inputId: Identity,
  path: Identity.refine((path) => !/^[A-Za-z]:|[\\\0]/.test(path)
    && path.split("/").every((name) => name !== "" && name !== ".." && name !== ".")),
  revision: Fingerprint,
  from: z.number().int().nonnegative(),
  to: z.number().int().positive(),
  selectionLength: z.number().int().positive(),
  selectionDigest: Fingerprint,
  leftLength: NeighborLength,
  leftDigest: Fingerprint,
  rightLength: NeighborLength,
  rightDigest: Fingerprint,
}).refine((anchor) => anchor.to - anchor.from === anchor.selectionLength && anchor.leftLength <= anchor.from)
export type ReviewAnchor = z.infer<typeof ReviewAnchorSchema>

const action = {
  actionKey: Identity,
  logEpoch: LogEpochSchema,
  revision: z.number().int().nonnegative(),
}
export const ReviewActionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...action, kind: z.literal("start"), revision: z.literal(0), anchor: ReviewAnchorSchema }),
  z.strictObject({ ...action, kind: z.literal("reply") }),
  z.strictObject({ ...action, kind: z.enum(["resolve", "reopen"]) }),
  z.strictObject({ ...action, kind: z.literal("reattach"), anchor: ReviewAnchorSchema }),
])
export type ReviewAction = z.infer<typeof ReviewActionSchema>

/** One message in a room log (§6). A reply carries `threadRoot`. */
export const MessageSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  author: z.union([z.literal(YOU_AUTHOR), z.string().min(1)]),
  at: z.number().int().nonnegative(),
  parts: z.array(MessagePartSchema),
  threadRoot: z.string().min(1).optional(),
  refs: z.array(StoredMessageRefSchema).optional(),
  receipt: ReceiptSchema.optional(),
  review: ReviewActionSchema.optional(),
  deliveries: z.array(z.strictObject({
    duckId: z.string().min(1),
    status: DeliveryStatusSchema,
    replyId: z.string().min(1).optional(),
    actions: z.array(QuerySummarySchema).optional(),
  })).optional(),
  /**
   * The turn that wrote the message, as the span of its author's conversation in the engine: the
   * entries after `after` up to `until` (§5). A message no engine turn wrote carries none.
   */
  turn: z.object({ after: z.string().min(1).optional(), until: z.string().min(1) }).optional(),
}).refine(({ review, roomId, threadRoot }) => {
  if (!review) return true
  if ("anchor" in review && review.anchor.roomId !== roomId) return false
  return (review.kind === "start") === (threadRoot === undefined)
})
export type Message = z.infer<typeof MessageSchema>

/** Tool results stay out of terminal transcripts and their exports, including inside folded blocks. */
export function publicMessagePart(part: MessagePart): MessagePart {
  if ("state" in part) return { type: part.type, state: part.state }
  if (part.type === "data-hidden") {
    return { type: part.type, data: { ...part.data, wraps: part.data.wraps.map(publicMessagePart) } }
  }
  return part
}

/** What a duck answers when it has nothing more to say; the session posts nothing for it (§4). */
export const SILENT_REPLY = "[silent]"

/** The system's own line (§3, §4): a save's edit card, a note no duck wrote. */
export const SYSTEM_AUTHOR = "system"

/** Who wrote a message: you, a duck, or the system itself. */
export type MessageAuthor = typeof YOU_AUTHOR | typeof SYSTEM_AUTHOR | DuckId

function picturesLine({ refs = [] }: Message): string | undefined {
  const count = refs.filter(({ kind }) => kind === "picture").length
  if (count === 0) return undefined
  return count === 1 ? "picture" : `${count} pictures`
}

/**
 * The one line a room's entry shows for a message (§6): its text, or, with no text, the type name
 * of its first block, or how many pictures it holds, or a dash when it carries none of them. The
 * line travels in the log index, which every connection holds for every room, so a longer one is cut
 * and marked cut rather than sent whole (§11). The core fills the index with it and the client reads
 * the same line, so the rule is stated once, here.
 */
export function roomLine(message: Message): string {
  const text = message.parts
    // `in` rather than `type === "text"`: a tool part's type is any `tool-…` string, so the
    // union does not narrow on the literal and `part.text` stays possibly absent.
    .flatMap((part) => ("text" in part ? [part.text] : []))
    .join(" ")
    .trim()
  const block = message.parts.find((part) => "data" in part)
  const line = text.length > 0 ? text : (block?.type.replace(/^data-/, "") ?? picturesLine(message) ?? "—")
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

import { z } from "zod"

import { LogEpochSchema, type Message, type MessageAuthor, ReviewAnchorSchema, YOU_AUTHOR } from "./message"

const Id = z.string().min(1).max(1024)
const command = { roomId: Id, logEpoch: LogEpochSchema, actionKey: Id }
const lifecycle = { ...command, rootId: Id, expectedRevision: z.number().int().nonnegative() }
const text = z.string().trim().min(1)

export const ReviewInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...command, kind: z.literal("start"), anchor: ReviewAnchorSchema, text }),
  z.strictObject({ ...command, kind: z.literal("reply"), rootId: Id, text }),
  z.strictObject({ ...lifecycle, kind: z.enum(["resolve", "reopen"]) }),
  z.strictObject({ ...lifecycle, kind: z.literal("reattach"), anchor: ReviewAnchorSchema }),
]).refine((value) => !("anchor" in value) || value.anchor.roomId === value.roomId)
export type ReviewInput = z.infer<typeof ReviewInputSchema>

export const ReviewStateSchema = z.strictObject({
  roomId: Id,
  rootId: Id,
  messageId: Id,
  logEpoch: LogEpochSchema,
  revision: z.number().int().nonnegative(),
  anchor: ReviewAnchorSchema,
  resolved: z.boolean(),
  conflict: z.literal(true).optional(),
})
export type ReviewState = z.infer<typeof ReviewStateSchema>

export interface ReviewPort {
  append(input: ReviewInput, author: MessageAuthor): Promise<ReviewState>
}

/** Apply only a contiguous, authorized lifecycle. A reply never consumes a revision. */
export function advanceReview(previous: ReviewState | undefined, message: Message): ReviewState | undefined {
  const event = message.review
  if (!event) return
  const { roomId, id: messageId, threadRoot } = message
  const { logEpoch, revision } = event
  if (event.kind === "start") {
    if (previous || threadRoot || event.anchor.roomId !== roomId) return
    return { roomId, rootId: messageId, messageId, logEpoch, revision, resolved: false, anchor: event.anchor }
  }
  if (!previous || previous.rootId !== threadRoot || previous.roomId !== roomId || previous.logEpoch !== logEpoch) return
  if (event.kind === "reply") return revision === previous.revision ? { ...previous, messageId } : undefined
  if (message.author !== YOU_AUTHOR || revision !== previous.revision + 1) return
  if (event.kind === "reattach") {
    if (event.anchor.roomId !== roomId || event.anchor.workspaceId !== previous.anchor.workspaceId) return
    return { ...previous, messageId, revision, anchor: event.anchor }
  }
  const resolved = event.kind === "resolve"
  if (resolved === previous.resolved) return
  return { ...previous, messageId, revision, resolved }
}

export function reviewStates(messages: readonly Message[]): Map<string, ReviewState> {
  const states = new Map<string, ReviewState>()
  for (const message of messages) {
    if (!message.review) continue
    const rootId = message.threadRoot ?? message.id
    const next = advanceReview(states.get(rootId), message)
    if (next) states.set(rootId, next)
  }
  return states
}

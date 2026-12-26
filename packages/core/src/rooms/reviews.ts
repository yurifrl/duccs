import { isDeepStrictEqual } from "node:util"

import {
  advanceReview, CommandError, type Message, type MessageAuthor,
  type ReviewAction, type ReviewInput, type ReviewState, SYSTEM_AUTHOR, YOU_AUTHOR,
} from "@duck/contracts"

import type { AppendMessageInput } from "./log"

/** Derived from the room log on open. Only committed records may change these lookups. */
export function reviewIndex() {
  const roots = new Map<string, ReviewState>()
  const receipts = new Map<string, { message: Message; state: ReviewState }>()

  function record(message: Message, state?: ReviewState) {
    if (!message.review || receipts.has(message.review.actionKey)) return
    const next = state ?? advanceReview(roots.get(message.threadRoot ?? message.id), message)
    if (!next) return
    roots.set(next.rootId, next)
    receipts.set(message.review.actionKey, { message, state: next })
  }

  async function publish(
    input: ReviewInput,
    author: MessageAuthor,
    create: (body: AppendMessageInput) => Message,
    append: (body: AppendMessageInput, message: Message) => Promise<Message>,
  ): Promise<ReviewState> {
    const { actionKey, roomId, logEpoch, kind } = input
    if (author === SYSTEM_AUTHOR || (author !== YOU_AUTHOR && "expectedRevision" in input)) {
      throw new CommandError("forbidden", "Only the developer can change a review.")
    }
    const threadRoot = input.kind === "start" ? undefined : input.rootId
    const current = threadRoot ? roots.get(threadRoot) : undefined
    const prior = receipts.get(actionKey)
    const base = { actionKey, logEpoch }
    const review: ReviewAction = input.kind === "start"
      ? { ...base, kind: input.kind, revision: 0, anchor: input.anchor }
      : input.kind === "reply"
        ? { ...base, kind: input.kind, revision: prior?.state.revision ?? current?.revision ?? 0 }
        : input.kind === "reattach"
          ? { ...base, kind: input.kind, revision: input.expectedRevision + 1, anchor: input.anchor }
          : { ...base, kind: input.kind, revision: input.expectedRevision + 1 }
    const text = "text" in input ? input.text
      : { resolve: "Resolved this review.", reopen: "Reopened this review.", reattach: "Reattached this review." }[input.kind]
    const body: AppendMessageInput = { roomId, author, logEpoch, threadRoot, parts: [{ type: "text", text }] }

    // The original result wins over a newer revision when an acknowledgement was lost.
    if (prior) {
      const { message } = prior
      if (message.author !== author || message.threadRoot !== threadRoot
        || !isDeepStrictEqual(message.review, review) || !isDeepStrictEqual(message.parts, body.parts)) {
        throw new CommandError("conflict", "This action ID already belongs to another review action.")
      }
      return structuredClone(prior.state)
    }
    if (kind !== "start" && !current) throw new CommandError("stale", "This review no longer exists.")
    if ("expectedRevision" in input && current && current.revision !== input.expectedRevision) {
      return { ...structuredClone(current), conflict: true }
    }
    const message = create(body)
    message.review = review
    const state = advanceReview(current, message)
    if (!state) throw new CommandError("conflict", "This change cannot be applied to the current review.")
    await append(body, message)
    record(message, state)
    return structuredClone(state)
  }

  return { record, publish }
}

import type { CommandPayloads, ComposerContext, ComposerRef } from "@duck/contracts"

import { hasMessage } from "./composer"
import type { Reply } from "./socket"

interface Draft {
  readonly text: string
  readonly refs: readonly ComposerRef[]
  readonly context?: ComposerContext
}

interface Attempt {
  sendId: string
  logEpoch: number
}

type Send = (payload: CommandPayloads["message.post"] & Attempt) => Promise<Reply<"message.post">>

interface Delivery {
  pending: boolean
  attached?: Attempt
  plain?: Attempt
}

const EMPTY: Draft = { text: "", refs: [] }

/** One window owns its drafts and local captures. A room binding can be recreated on every render. */
export function createMessageDrafts(changed: () => void = () => {}) {
  const drafts = new Map<string, { draft: Draft; delivery: Delivery }>()

  function replace(key: string, draft?: Draft, delivery: Delivery = { pending: false }) {
    const previous = drafts.get(key)?.draft.context
    if (draft) drafts.set(key, { draft, delivery })
    else drafts.delete(key)
    if (previous !== draft?.context) previous?.onRelease?.()
    changed()
  }

  function inRoom(roomId: string | undefined, send: Send) {
    const key = (threadRoot?: string) => JSON.stringify([roomId, threadRoot])
    const draftFor = (threadRoot?: string) => drafts.get(key(threadRoot))?.draft ?? EMPTY

    function updateDraft(change: Partial<Draft>, threadRoot?: string) {
      if (!roomId) return
      const before = draftFor(threadRoot)
      const { text = before.text, refs = before.refs } = change
      const context = "context" in change ? change.context : before.context
      const sameRefs = refs === before.refs || (refs.length === before.refs.length && refs.every(({ kind, id }, i) =>
        kind === before.refs[i]?.kind && id === before.refs[i]?.id))
      if (text === before.text && context === before.context && sameRefs) return
      // Capture only public reference fields. Later edits to caller-owned arrays cannot alter a retry.
      replace(key(threadRoot), {
        text, refs: sameRefs ? before.refs : refs.map(({ kind, id }) => ({ kind, id })),
        ...(context ? { context } : {}),
      })
    }

    async function post(logEpoch: number, threadRoot?: string, withoutContext = false): Promise<Reply<"message.post"> | undefined> {
      const id = key(threadRoot)
      const entry = drafts.get(id)
      if (!roomId || !entry || entry.delivery.pending) return
      const { draft, delivery } = entry
      const context = withoutContext ? undefined : draft.context
      if (!context && !hasMessage(draft.text, draft.refs)) return

      // A retry keeps the first epoch, even if a room clear happened before the reply arrived.
      const mode = context ? "attached" : "plain"
      const attempt = delivery[mode] ??= { sendId: crypto.randomUUID(), logEpoch }
      delivery.pending = true
      try {
        const result = await send({
          ...attempt, roomId, text: draft.text.trim(),
          ...(threadRoot === undefined ? {} : { threadRoot }),
          ...(draft.refs.length ? { refs: [...draft.refs] } : {}),
          ...(context ? { contextId: context.contextId, ticket: context.ticket } : {}),
        })
        if (!result.ok) return result
        if (result.payload?.logEpoch !== attempt.logEpoch) {
          return { ok: false, error: { code: "unconfirmed", message: "The room did not confirm delivery." } }
        }
        const current = drafts.get(id)
        if (current?.delivery === delivery) replace(id)
        else if (draft.context && current?.draft.context === draft.context) {
          // Preserve a later edit and its own retry identity, but retire the consumed capture once.
          const { text, refs } = current.draft
          replace(id, { text, refs }, current.delivery)
        }
        return result
      } finally {
        delivery.pending = false
      }
    }

    return { draftFor, updateDraft, post }
  }

  return { inRoom }
}

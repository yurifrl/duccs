import type { ComposerContext } from "@duck/contracts"
import type { ComposerRef } from "@duck/ui"
import { useRef, useState } from "react"

import type { Core } from "../connection/use-core"

interface Draft {
  text: string
  refs: ComposerRef[]
  context?: ComposerContext
}

interface Attempt {
  sendId: string
  logEpoch: number
}

interface Delivery {
  pending: boolean
  original?: Attempt
  withoutContext?: Attempt
}

const EMPTY: Draft = { text: "", refs: [] }

/** Each edit creates a new draft. Retrying an unchanged draft reuses its original ID and epoch. */
export function useMessageDrafts(roomId: string | undefined, request: Core["request"]) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const attempts = useRef(new WeakMap<Draft, Delivery>())
  const key = (threadRoot?: string) => JSON.stringify([roomId, threadRoot])
  const draftFor = (threadRoot?: string) => drafts[key(threadRoot)] ?? EMPTY

  function updateDraft(change: Partial<Draft>, threadRoot?: string) {
    if (!roomId) return
    const id = key(threadRoot)
    const previous = drafts[id]?.context
    if ("context" in change && previous !== change.context) previous?.onRelease?.()
    setDrafts((all) => ({ ...all, [id]: { ...(all[id] ?? EMPTY), ...change } }))
  }

  async function post(logEpoch: number, threadRoot?: string, withoutContext = false) {
    const id = key(threadRoot)
    const draft = drafts[id]
    if (!roomId || !draft) return
    const { refs } = draft
    const context = withoutContext ? undefined : draft.context
    const text = draft.text.trim()
    if (!text && !refs.length && !context) return
    const delivery: Delivery = attempts.current.get(draft) ?? { pending: false }
    if (delivery.pending) return
    const mode = withoutContext && draft.context ? "withoutContext" : "original"
    const attempt = delivery[mode] ??= { sendId: crypto.randomUUID(), logEpoch }
    delivery.pending = true
    attempts.current.set(draft, delivery)
    try {
      const result = await request("message.post", {
        roomId,
        text,
        sendId: attempt.sendId,
        logEpoch: attempt.logEpoch,
        ...(threadRoot === undefined ? {} : { threadRoot }),
        ...(refs.length ? { refs } : {}),
        ...(context ? { contextId: context.contextId, ticket: context.ticket } : {}),
      })
      if (!result.ok) return result
      if (result.payload?.logEpoch !== attempt.logEpoch) {
        return { ok: false as const, error: { code: "unconfirmed", message: "The room did not confirm delivery." } }
      }
      setDrafts((all) => {
        const current = all[id]
        if (current === draft) {
          const { [id]: accepted, ...rest } = all
          return rest
        }
        // A later edit keeps its text and refs, but cannot send a consumed ticket again.
        if (!draft.context || current?.context !== draft.context) return all
        const { context: consumed, ...next } = current
        return { ...all, [id]: next }
      })
      draft.context?.onRelease?.()
      return result
    } finally {
      delivery.pending = false
    }
  }

  return { draftFor, updateDraft, post }
}

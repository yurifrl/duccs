import {
  MAX_MESSAGE_PICTURES, MAX_PICTURE_BYTES, PictureNameSchema, type CommandPayloads, type ComposerContext,
  type ComposerRef,
} from "@duck/contracts"

import { hasMessage } from "./composer"
import type { Reply } from "./socket"

interface Draft {
  readonly text: string
  readonly refs: readonly ComposerRef[]
  readonly context?: ComposerContext
}

/** A draft as it is read. `attaching` counts its pictures still uploading, and is absent when there are none. */
interface DraftView extends Draft {
  readonly attaching?: number
}

/** A picture ready to upload: already within the size limits, under the name its file had. */
export interface PreparedPicture {
  readonly name: string
  readonly bytes: Uint8Array
}

interface Attempt {
  sendId: string
  logEpoch: number
}

type Send = (payload: CommandPayloads["message.post"] & Attempt) => Promise<Reply<"message.post">>
type AddPicture = (payload: CommandPayloads["picture.add"]) => Promise<Reply<"picture.add">>

interface Delivery {
  pending: boolean
  attached?: Attempt
  plain?: Attempt
}

const EMPTY: Draft = { text: "", refs: [] }

const refused = (message: string) => ({ ok: false as const, error: { code: "invalid", message } })

/** One window owns its drafts and local captures. A room binding can be recreated on every render. */
export function createMessageDrafts(changed: () => void = () => {}) {
  const drafts = new Map<string, { draft: Draft; delivery: Delivery }>()
  // Kept beside the drafts, so a post that ends during an upload does not lose count of it.
  const uploads = new Map<string, Set<ReturnType<AddPicture>>>()

  function replace(key: string, draft?: Draft, delivery: Delivery = { pending: false }) {
    const previous = drafts.get(key)?.draft.context
    if (draft) drafts.set(key, { draft, delivery })
    else drafts.delete(key)
    if (previous !== draft?.context) previous?.onRelease?.()
    changed()
  }

  /** A caller that cannot add pictures passes no `addPicture`, and gets no `attach`. */
  function inRoom(roomId: string | undefined, send: Send, addPicture?: AddPicture) {
    const key = (threadRoot?: string) => JSON.stringify([roomId, threadRoot])
    function draftFor(threadRoot?: string): DraftView {
      const draft = drafts.get(key(threadRoot))?.draft ?? EMPTY
      const attaching = uploads.get(key(threadRoot))?.size
      return attaching ? { ...draft, attaching } : draft
    }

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
        text, refs: sameRefs ? before.refs : refs.map(ref => ref.kind === "picture"
          ? { kind: ref.kind, id: ref.id, name: ref.name }
          : { kind: ref.kind, id: ref.id }),
        ...(context ? { context } : {}),
      })
    }

    /** Uploads at once and answers for each picture in order. One that fails leaves the others. */
    const attach = roomId && addPicture && ((pictures: readonly PreparedPicture[], threadRoot?: string) => {
      const id = key(threadRoot)
      return Promise.all(pictures.map(async ({ name: given, bytes }): Promise<Reply<"picture.add">> => {
        const { data: name } = PictureNameSchema.safeParse(given)
        if (!name) return refused("Rename this picture, then attach it again.")
        if (bytes.byteLength > MAX_PICTURE_BYTES) return refused(`${name} is too large to attach.`)
        const { refs, attaching = 0 } = draftFor(threadRoot)
        if (refs.filter(({ kind }) => kind === "picture").length + attaching >= MAX_MESSAGE_PICTURES) {
          return refused(`A message holds at most ${MAX_MESSAGE_PICTURES} pictures.`)
        }

        const upload = addPicture({ roomId, data: bytes.toBase64() })
        const running = uploads.get(id) ?? new Set()
        uploads.set(id, running.add(upload))
        changed()
        try {
          const reply = await upload
          if (reply.ok) {
            updateDraft({ refs: [...draftFor(threadRoot).refs, { kind: "picture", id: reply.payload.id, name }] }, threadRoot)
          }
          return reply
        } finally {
          running.delete(upload)
          if (!running.size) uploads.delete(id)
          changed()
        }
      }))
    })

    /**
     * Waits for the draft's pictures to upload. When one of those fails nothing is sent: `attach`
     * reports why, and the person decides whether to send without it.
     */
    async function post(logEpoch: number, threadRoot?: string, withoutContext = false): Promise<Reply<"message.post"> | undefined> {
      const id = key(threadRoot)
      if (drafts.get(id)?.delivery.pending) return
      for (let running = uploads.get(id); running; running = uploads.get(id)) {
        const replies = await Promise.all(running)
        if (replies.some(({ ok }) => !ok)) return
      }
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

    return { draftFor, updateDraft, post, attach: attach || undefined }
  }

  return { inRoom }
}

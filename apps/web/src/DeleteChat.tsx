import { libraryPath, roomKindOf, roomPhrase, type LibraryFile, type Room } from "@duck/contracts"
import { FileDialog, type RequestFn } from "@duck/ui"
import { useState } from "react"
import type { Files } from "./files/use-files"

/** Confirm only identities and revisions the person saw. Edits, new links and
 * newly created files must never be swept into a pending deletion. */
export function DeleteChat({ room, label, files, request, report }: {
  room: Room
  /** What the person sees the room called. */
  label: string
  files: Files
  request: RequestFn
  report(message: string): void
}) {
  const [review, setReview] = useState<LibraryFile[]>()
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const exclusive = review?.filter(file => file.roomIds.length === 1) ?? []
  const question = `Delete ${roomPhrase(roomKindOf(room), label)}?`
  const shared = (review?.length ?? 0) - exclusive.length

  async function confirm() {
    if (busy) return
    if (files.tabs.some(file => files.hasDraft(file.path, room.id))) {
      report("Save or discard your pending edits before deleting this chat.")
      setReview(undefined)
      return
    }
    setBusy(true)
    try {
      const result = await request("room.delete", {
        roomId: room.id,
        ...(remove && exclusive.length ? { deleteFiles: exclusive.map(({ id, version }) => ({ id, version })) } : {}),
      })
      if (!result.ok) report(result.error.message)
    } finally {
      setBusy(false)
      setReview(undefined)
    }
  }

  async function reviewFiles() {
    if (!files.library.linked.length) {
      if (window.confirm(`${question} Its messages and pages will be deleted. Files will be kept.`)) {
        await confirm()
      }
      return
    }
    setRemove(false)
    setReview(files.library.linked)
  }

  return (
    <>
      <button type="button" className="danger" disabled={busy} onClick={() => void reviewFiles()}>Delete chat</button>
      {review && (
        <FileDialog title={question} dismiss={() => !busy && setReview(undefined)}>
          <p>Messages and pages will be deleted. Files stay in your library by default.</p>
          {shared > 0 && <p>{shared} shared {shared === 1 ? "file stays" : "files stay"} linked elsewhere.</p>}
          {exclusive.length > 0 && (
            <>
              <label>
                <input type="checkbox" checked={remove} disabled={busy} onChange={e => setRemove(e.target.checked)} />
                Also delete {exclusive.length === 1 ? "this file" : "these files"} from the library
              </label>
              <ul className="delete-chat-files">
                {exclusive.map(file => <li key={libraryPath(file)}><bdi>{file.name}</bdi></li>)}
              </ul>
            </>
          )}
          <footer>
            <button disabled={busy} onClick={() => setReview(undefined)}>Cancel</button>
            <button disabled={busy} className="danger" onClick={() => void confirm()}>
              {remove ? "Delete chat and files" : "Delete chat, keep files"}
            </button>
          </footer>
        </FileDialog>
      )}
    </>
  )
}

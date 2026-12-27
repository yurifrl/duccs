import { libraryPath, type LibraryFile } from "@duck/contracts"
import { FileDialog, FileRows, type TreeRow } from "@duck/ui"
import { useState } from "react"

import type { Files } from "./use-files"

type Choice = {
  file: LibraryFile
  at?: { x: number; y: number }
  deleting?: boolean
}

function channelCount(file: LibraryFile) {
  const n = file.roomIds.length
  return n ? n + (n === 1 ? " channel" : " channels") : "Unlinked"
}

/** Both views use stable file identities. A matching name in another channel
 * never makes the contents readable without an explicit link. */
export function Library({ files, channel, onOpen }: {
  files: Files
  channel?: boolean
  onOpen?: () => void
}) {
  const { library } = files
  const { room } = library
  const [choice, setChoice] = useState<Choice>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const source = channel ? library.linked : library.files
  const records = new Map(source.map((file) => [libraryPath(file), file]))
  const rows: TreeRow[] = [...records].map(([path, file]) => ({
    key: file.id, label: file.name, kind: "content", path, level: 1, opens: false, open: false,
  }))
  const linked = (file: LibraryFile) => !!room && file.roomIds.includes(room)

  function dismiss() {
    if (busy) return
    setChoice(undefined)
    setError(undefined)
  }

  async function perform(operation: () => Promise<string | undefined>, open = false) {
    if (busy) return
    setBusy(true)
    try {
      const problem = await operation()
      setError(problem)
      if (!problem) {
        setChoice(undefined)
        if (open) onOpen?.()
      }
    } finally {
      setBusy(false)
    }
  }
  function select(path: string) {
    const file = records.get(path)!
    if (linked(file)) void perform(() => files.open(path), true)
    else setChoice({ file })
  }
  function menu(row: TreeRow, x: number, y: number) {
    setChoice({ file: records.get(row.path)!, at: { x, y } })
  }
  const selected = choice?.file
  return (
    <div className="file-library">
      {!channel && <p className="file-tip">{room
        ? "Link a file to open it here. Files stay in the library when a channel closes."
        : "Open a channel to link a file. You can still delete files here."}</p>}
      {rows.length ? (
        <FileRows label={channel ? "Channel files" : "File library"} rows={rows}
          selected={files.current?.path} fold={() => {}} onOpen={select} onMenu={menu}
          actions={(row) => {
            const file = records.get(row.path)!
            return (
              <div className="entry-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                {room && !linked(file)
                  ? <button className="file-link" disabled={busy} aria-label={"Link " + file.name}
                    onClick={() => void perform(() => library.link(file, true), true)}>Link</button>
                  : (!channel || file.roomIds.length > 1) && <small>{channelCount(file)}</small>}
                <button className="entry-menu" aria-label={"Actions for " + file.name} aria-haspopup="dialog"
                  title={"Actions for " + file.name} onClick={(event) => {
                    const bounds = event.currentTarget.getBoundingClientRect()
                    menu(row, bounds.left, bounds.bottom)
                  }}>•••</button>
              </div>
            )
          }} />
      ) : <p className="file-tip">{channel ? "Create a file or link one from the library." : "No files in the library yet."}</p>}
      {error && !choice && <div role="alert">{error} <button onClick={dismiss}>Dismiss</button></div>}
      {choice && selected && (
        <FileDialog key={choice.deleting ? "delete" : "actions"} title={choice.deleting ? "Delete file?" : selected.name} at={choice.at} dismiss={dismiss}>
          {choice.deleting ? (
            <>
              <p>Permanently delete <strong>{selected.name}</strong> from the library
                {selected.roomIds.length ? " and " + channelCount(selected) : ""}?</p>
              <footer>
                <button disabled={busy} onClick={dismiss}>Cancel</button>
                <button disabled={busy} className="danger" onClick={() => void perform(() => library.remove(selected))}>
                  Delete file
                </button>
              </footer>
            </>
          ) : (
            <>
              {choice.at && <strong>{selected.name}</strong>}
              {room && (
                <button disabled={busy} onClick={() => void perform(
                  () => library.link(selected, !linked(selected)), !linked(selected),
                )}>
                  {linked(selected) ? "Unlink from channel" : "Link to this channel"}
                </button>
              )}
              <button disabled={busy} className="danger" onClick={() => setChoice({ file: selected, deleting: true })}>
                Delete from library…
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </FileDialog>
      )}
    </div>
  )
}

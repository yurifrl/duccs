import type { Workspace, WorkspaceDirectory, WorkspaceKind } from "@duck/contracts"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { FileGlyph } from "./FileGlyph"
import { shortPath } from "./short-path"
import type { RequestFn } from "./useSurface"

export function FileDialog({ title, children, dismiss, at }: {
  at?: { x: number; y: number }
  title: string
  children: ReactNode
  dismiss: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // Close before React removes the node so the browser can restore focus to its opener.
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    if (at) {
      dialog.style.left = Math.max(4, Math.min(at.x, innerWidth - dialog.offsetWidth - 4)) + "px"
      dialog.style.top = Math.max(4, Math.min(at.y, innerHeight - dialog.offsetHeight - 4)) + "px"
    }
    return () => dialog.close()
  }, [at])
  return (
    <dialog className={at ? "file-dialog file-menu" : "file-dialog"} ref={ref} aria-label={title}
      onCancel={(event) => {
        // A dialog opened from this one reports its own Escape here too; that closes only itself.
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        dismiss()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div>
        {!at && <header>
          <h2>{title}</h2>
          <button type="button" aria-label="Close dialog" onClick={dismiss}>×</button>
        </header>}
        {children}
      </div>
    </dialog>
  )
}

type BrowseFilesProps = {
  kind: WorkspaceKind
  request: RequestFn
  home?: string
  saved: readonly Workspace[]
  onChoose: (path: string) => Promise<string | undefined>
  onCancel: () => void
}

/** Browse the machine running Duccs, one directory at a time, in the browser. */
export function BrowseFiles({ request, home, kind, saved, onChoose, onCancel }: BrowseFilesProps) {
  const files = kind === "file"
  const title = files ? "Add file" : "Add workspace"
  const [directory, setDirectory] = useState<WorkspaceDirectory>()
  const [typed, setTyped] = useState("~")
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const latest = useRef(0)

  async function visit(path: string, showHidden = hidden, more = false) {
    const ticket = ++latest.current
    setError(undefined)
    setLoading(true)
    const reply = await request("workspace.browse", {
      path, picker: kind, hidden: showHidden, offset: more ? directory?.entries.length : 0,
    })
    if (ticket !== latest.current) return
    setLoading(false)
    if (!reply.ok) {
      setError(reply.error.message)
      return
    }
    const page = reply.payload
    setDirectory(more && directory ? { ...page, entries: [...directory.entries, ...page.entries] } : page)
    setTyped(shortPath(page.path, home))
    setHidden(showHidden)
  }

  useEffect(() => {
    void visit("~")
    return () => { latest.current++ }
  }, [request, home])

  async function choose(path: string) {
    setBusy(true)
    const message = await onChoose(path.trim())
    setBusy(false)
    setError(message)
  }

  return (
    <FileDialog title={title} dismiss={() => { if (!busy) onCancel() }}>
      <p>{files ? "Choose one file. Other files in its folder stay outside the chat." : "Choose a project folder. Right-click any file or folder to enable watch."}</p>
      <form className="folder-location" onSubmit={(event) => {
        event.preventDefault()
        void visit(typed)
      }}>
        <button type="button" onClick={() => void visit("~")}>Home</button>
        <button type="button" aria-label="Parent folder" title="Parent folder"
          disabled={!directory?.parent} onClick={() => directory?.parent && void visit(directory.parent)}>↑</button>
        <input required aria-label={files ? "File or folder path" : "Folder path"} value={typed}
          onChange={(event) => setTyped(event.target.value)} onFocus={(event) => event.target.select()} />
        <button>Go</button>
      </form>
      {saved.length > 0 && (
        <div className="saved-folders" aria-label="Saved workspaces">
          <span>Saved</span>
          {saved.map((folder) => (
            <button key={folder.id} disabled={busy} title={folder.root} onClick={() => void choose(folder.root)}>
              <FileGlyph kind="path" />
              <span>{folder.name}<small>{folder.root}</small></span>
            </button>
          ))}
        </div>
      )}
      <div className="folder-list" key={directory?.path} aria-busy={loading}>
        {directory?.entries.map(({ path, kind }) => {
          const full = (directory.path === "/" ? "" : directory.path) + "/" + path
          return (
            <button key={path} disabled={busy} onClick={() => kind === "dir" ? void visit(full) : void choose(full)}>
              <FileGlyph kind={kind === "dir" ? "path" : "content"} />
              <span>{path}</span><span aria-hidden>{kind === "dir" ? "›" : "+"}</span>
            </button>
          )
        })}
        {loading ? <p>Loading…</p> : directory?.entries.length === 0 && <p>{files ? "Empty folder" : "No subfolders"}</p>}
        {directory && directory.entries.length < directory.total &&
          <button onClick={() => void visit(directory.path, hidden, true)}>Show more</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <label>
          <input type="checkbox" checked={hidden}
            onChange={() => void visit(directory?.path ?? typed, !hidden)} />
          {files ? "Hidden files" : "Hidden folders"}
        </label>
        <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="primary" disabled={busy || loading || !typed.trim() || typed.trim() === "/" ||
            (files && !!directory && typed === shortPath(directory.path, home))}
          onClick={() => void choose(typed)}>{busy ? "Adding…" : title}</button>
      </footer>
    </FileDialog>
  )
}

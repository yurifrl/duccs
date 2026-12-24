import { PanelToggle, tailOfPath } from "@duck/ui"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { EditorView } from "@codemirror/view"
import { openSearchPanel } from "@codemirror/search"
import { changed, type BufferState, type Files } from "./use-files"
import { codeState, languageOf } from "./code"

function Code({ file, files, ask }: { file: BufferState; files: Files; ask: (selection: string) => void }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(files)
  latest.current = files
  const [location, setLocation] = useState("")
  const [compare, setCompare] = useState(false)
  useLayoutEffect(() => {
    const parent = host.current!
    const dark = getComputedStyle(parent).colorScheme !== "light"
    const editor = new EditorView({
      parent,
      state: file.editor ?? codeState(file.path, file.base, file.truncated, dark),
      dispatchTransactions(transactions, instance) {
        instance.update(transactions)
        const state = instance.state
        if (transactions.some((t) => t.docChanged || t.selection)) {
          latest.current.patch(file.path, (f) => ({ ...f, editor: state }))
          updatePosition()
        }
      },
    })
    function updatePosition() {
      const head = editor.state.selection.main.head
      const row = editor.state.doc.lineAt(head)
      setLocation("Ln " + row.number + " · Col " + (head - row.from + 1))
    }
    updatePosition()
    view.current = editor
    return () => {
      editor.destroy()
      view.current = null
    }
  }, [file.path])
  useLayoutEffect(() => {
    const editor = view.current
    if (
      editor &&
      !file.editor &&
      (editor.state.readOnly !== file.truncated || editor.state.sliceDoc() !== file.base)
    ) {
      const anchor = Math.min(editor.state.selection.main.head, file.base.length)
      const state = codeState(
        file.path,
        file.base,
        file.truncated,
        getComputedStyle(host.current!).colorScheme !== "light",
      )
      editor.setState(state.update({ selection: { anchor: Math.min(anchor, state.doc.length) } }).state)
    }
  }, [file.base, file.editor, file.truncated])
  return (
    <>
      <div className="file-actions">
        <span title={file.path}>
          <bdi>{tailOfPath(file.path)}</bdi>
        </span>
        <button onClick={() => view.current && openSearchPanel(view.current)}>Find</button>
        <button
          onClick={() => {
            const state = view.current!.state
            const { from, to } = state.selection.main
            ask(state.sliceDoc(from, to))
          }}
        >
          Ask in chat
        </button>
        <button
          className={changed(file) ? "primary" : "file-saved"}
          disabled={!changed(file) || file.truncated || file.saving || file.incoming !== undefined}
          onClick={() => void files.save()}
        >
          {file.truncated ? "Read only" : file.saving ? "Saving…" : changed(file) ? "Save" : "Saved"}
        </button>
      </div>
      {file.truncated && <div role="status">Preview only · this file exceeds the editing limit.</div>}
      {file.error && <div role="alert">{file.error}</div>}
      {file.incoming !== undefined && (
        <div role="alert">
          Disk changed. Your draft is preserved.
          <button onClick={() => setCompare(!compare)}>{compare ? "Hide disk version" : "Compare"}</button>
          <button
            onClick={() => {
              if (confirm("Replace your draft with the version on disk?"))
                files.patch(file.path, (f) => ({ path: f.path, base: f.incoming!, truncated: false }))
            }}
          >
            Reload disk
          </button>
          <button
            onClick={() => files.patch(file.path, (f) => ({ ...f, base: f.incoming!, incoming: undefined }))}
          >
            Keep draft
          </button>
          {compare && <pre>{file.incoming}</pre>}
        </div>
      )}
      <div className="code-host" ref={host} />
      <div className="file-status">
        <span>{languageOf(file.path)?.name ?? "Plain text"}</span>
        <span>{changed(file) ? "Unsaved" : "Watching for changes"}</span>
        <span>{location}</span>
      </div>
    </>
  )
}

export default function FileEditor({
  files,
  tree,
  folders,
  ask,
}: {
  files: Files
  tree: ReactNode
  folders: string[]
  ask: (selection: string) => void
}) {
  const [drawer, setDrawer] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [creating, setCreating] = useState(false)
  const file = files.current
  useLayoutEffect(() => setDrawer(false), [file?.path])
  return (
    <div
      className="files-pane"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "s") {
          e.preventDefault()
          void files.save()
        }
        if (e.key === "Escape") {
          setDrawer(false)
          setCreating(false)
        }
      }}
    >
      <div className={file ? "file-tabs" : "file-start"}>
        <nav aria-label="File controls">
          {file && (
            <PanelToggle
              label="Toggle file tree"
              onClick={() => {
                setDrawer(!drawer)
                setCollapsed(!collapsed)
              }}
            />
          )}
          <span>{file ? "Files" : "Project files"}</span>
          <button
            type="button"
            title="New file"
            aria-label="New file"
            className="file-new"
            aria-expanded={creating}
            onClick={() => setCreating(!creating)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M8 2.5v11M2.5 8h11" />
            </svg>
            {!file && "New file"}
          </button>
        </nav>
        {files.tabs.map((f) => (
          <div key={f.path} className={file === f ? "active" : ""}>
            <button title={f.path} onClick={() => files.select(f.path)}>
              <strong data-language={languageOf(f.path)?.name} aria-hidden="true">
                {languageOf(f.path)?.name[0]}
              </strong>
              {f.path.split("/").at(-1)}
              {changed(f) ? " •" : ""}
            </button>
            <button aria-label={"Close " + f.path} onClick={() => files.close(f)}>
              ×
            </button>
          </div>
        ))}
      </div>
      {creating && (
        <form
          className="create-file"
          onSubmit={(e) => {
            e.preventDefault()
            const path = String(new FormData(e.currentTarget).get("path")).trim()
            if (path) void files.open(path, true)
            setCreating(false)
          }}
        >
          <input
            name="path"
            autoFocus
            required
            aria-label="New file path"
            defaultValue={folders[0] ? folders[0] + "/" : ""}
            placeholder="Full path inside a watched folder"
          />
          <button className="primary">Create</button>
          <button type="button" onClick={() => setCreating(false)}>
            Cancel
          </button>
        </form>
      )}
      {files.error && (
        <div role="alert">
          {files.error} <button onClick={() => files.report()}>Dismiss</button>
        </div>
      )}
      <div className="files-body">
        <aside
          className={(drawer || !file ? "shown " : "") + (collapsed && file ? "collapsed" : "")}
          onClick={(e) => {
            if ((e.target as Element).closest("[role=treeitem]:not([aria-expanded])")) setDrawer(false)
          }}
        >
          {tree}
        </aside>
        {file && (
          <section className="file-buffer">
            <Code key={file.path} file={file} files={files} ask={ask} />
          </section>
        )}
      </div>
    </div>
  )
}

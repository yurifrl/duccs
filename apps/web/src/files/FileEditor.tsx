import { workspaceForPath } from "@duck/contracts"
import { FileGlyph, PanelToggle, tailOfPath } from "@duck/ui"
import { Explorer, WatchButton, type ExplorerProps } from "./FileExplorer"
import type { FileAction } from "./explorer"
import { FileActionDialog } from "./FileActionDialog"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { EditorView } from "@codemirror/view"
import { openSearchPanel } from "@codemirror/search"
import { changed, resolveConflict, type BufferState } from "./use-files"
import type { EditorHost } from "./editor-host"
import type { Extension } from "@codemirror/state"
import { codeState, editorContributions, languageOf } from "./code"

type FileEditorProps = ExplorerProps & {
  ask: () => void
  host?: EditorHost
  toolbar?: ReactNode
  extensions?: readonly Extension[]
  treeCollapsed: boolean
  onTreeCollapsed: (collapsed: boolean) => void
}

function Code({ file, files, ask, spaces, host: port, toolbar, extensions }:
  Pick<FileEditorProps, "files" | "ask" | "spaces" | "host" | "toolbar" | "extensions"> & { file: BufferState }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(files)
  latest.current = files
  const [location, setLocation] = useState("")
  const [compare, setCompare] = useState(false)
  const watch = spaces.watching(file.path)
  const status = watch?.quiet ? "Watching quietly" : watch ? "Watching" : "On disk"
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
          const edited = transactions.some((t) => t.docChanged)
          latest.current.patch(file.path, (f) => ({
            ...f, editor: state, revision: (f.revision ?? 0) + (edited ? 1 : 0),
          }))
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
    const detach = port?.attach(file.path, editor)
    return () => {
      detach?.()
      editor.destroy()
      view.current = null
    }
  }, [file.path, port])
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
  useLayoutEffect(() => {
    const editor = view.current
    if (!editor) return
    try {
      editor.dispatch({ effects: editorContributions.reconfigure(extensions ?? []) })
    } catch {
      latest.current.report("An editor extension could not load.")
      editor.dispatch({ effects: editorContributions.reconfigure([]) })
    }
  }, [extensions, file.base, file.truncated, port])
  return (
    <>
      <div className="file-actions">
        <span title={file.path}>
          <bdi>{tailOfPath(file.path)}</bdi>
        </span>
        {workspaceForPath(spaces.linked, file.path) && <WatchButton spaces={spaces} path={file.path} />}
        <button onClick={() => view.current && openSearchPanel(view.current)}>Find</button>
        <button onClick={ask}>Ask in chat</button>
        {toolbar}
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
              if (confirm("Replace your draft with the version on disk?")) {
                files.patch(file.path, (f) => resolveConflict(f, "reload"))
                view.current?.focus()
              }
            }}
          >
            Reload disk
          </button>
          <button
            onClick={() => {
              files.patch(file.path, (f) => resolveConflict(f, "keep"))
              view.current?.focus()
            }}
          >
            Keep draft
          </button>
          {compare && <pre>{file.incoming.text}</pre>}
        </div>
      )}
      <div className="code-host" ref={host} />
      <div className="file-status">
        <span>{languageOf(file.path)?.name ?? "Plain text"}</span>
        <span>{changed(file) ? "Unsaved" : file.error ? "Unavailable" : status}</span>
        <span>{location}</span>
      </div>
    </>
  )
}

export default function FileEditor(props: FileEditorProps) {
  const { files, spaces, ask, refresh } = props
  const [drawer, setDrawer] = useState(false)
  const tree = useRef<HTMLElement>(null)
  const [compact, setCompact] = useState(false)
  useLayoutEffect(() => {
    const aside = tree.current!
    const pane = aside.closest(".files-pane")
    if (!pane || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      setCompact(getComputedStyle(aside).getPropertyValue("--tree-drawer").trim() === "1")
    })
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])
  const [action, setAction] = useState<FileAction>()
  const file = files.current
  const notice = file?.saveError ?? files.error
  function dismissNotice() {
    if (file?.saveError) files.patch(file.path, (f) => ({ ...f, saveError: undefined }))
    else files.report()
  }
  const parent = file && workspaceForPath(spaces.linked, file.path)?.kind === "dir"
    ? file.path.slice(0, file.path.lastIndexOf("/"))
    : spaces.linked.find((item) => item.kind === "dir")?.root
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
        }
      }}
    >
      <div className={file ? "file-tabs" : "file-start"}>
        <nav aria-label="File controls">
          {file && (
            <PanelToggle
              label="Toggle file tree"
              controls="file-tree"
              expanded={compact ? drawer : !props.treeCollapsed}
              onClick={() => compact ? setDrawer(!drawer) : props.onTreeCollapsed(!props.treeCollapsed)}
            />
          )}
          <span>Files</span>
          <button className="file-open" aria-label="Add workspace" title="Add workspace"
            onClick={() => spaces.browse("dir")}>
            <FileGlyph kind="path" />{!file && "Add workspace"}
          </button>
          <button className="file-open" aria-label="Add file" title="Add file"
            onClick={() => spaces.browse("file")}>
            <FileGlyph kind="content" />{!file && "Add file"}
          </button>
          {parent && <button
            type="button"
            title="New file"
            aria-label="New file"
            className="file-new"
            onClick={() => setAction({ kind: "file", path: parent })}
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
          </button>}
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
      {action && (
        <FileActionDialog action={action} files={files} spaces={spaces} close={(changed) => {
          setAction(undefined)
          if (changed) refresh()
        }} />
      )}
      {notice && (
        <div role="alert">
          {notice} <button onClick={dismissNotice}>Dismiss</button>
        </div>
      )}
      <div className="files-body">
        <aside
          ref={tree}
          id="file-tree"
          className={(drawer || !file ? "shown " : "") + (props.treeCollapsed && file ? "collapsed" : "")}
          onClick={(e) => {
            const el = e.target as Element
            if (!el.closest("button") && el.closest("[role=treeitem]:not([aria-expanded])")) setDrawer(false)
          }}
        >
          <Explorer {...props} act={setAction} />
        </aside>
        {file && (
          <section className="file-buffer">
            <Code key={file.path} file={file} files={files} ask={ask} spaces={spaces}
              host={props.host} toolbar={props.toolbar} extensions={props.extensions} />
          </section>
        )}
      </div>
    </div>
  )
}

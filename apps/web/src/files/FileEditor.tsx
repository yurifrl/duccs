import { workspaceForPath } from "@duck/contracts"
import { FileGlyph, PanelToggle, tailOfPath } from "@duck/ui"
import { Explorer, WatchButton, type ExplorerProps } from "./FileExplorer"
import type { FileAction } from "./explorer"
import { FileActionDialog } from "./FileActionDialog"
import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { EditorView } from "@codemirror/view"
import { openSearchPanel } from "@codemirror/search"
import { changed, resolveConflict, type BufferState } from "./file-buffers"
import { Library } from "./Library"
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

function Code({ file, files, ask, spaces, host: port, extensions, save }:
  Pick<FileEditorProps, "files" | "ask" | "spaces" | "host" | "extensions"> & { file: BufferState; save: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef(files)
  latest.current = files
  const [compare, setCompare] = useState(false)
  const library = file.libraryVersion !== undefined
  const saveAs = library && files.library.local
  const canSave = (saveAs || changed(file)) && !file.truncated && !file.saving && !file.incoming
  const saveLabel = file.truncated ? "Read only" : file.saving ? "Saving…" : saveAs ? "Save as…"
    : changed(file) ? "Save" : library ? "Autosaved" : "Saved"
  const location = library ? "in the library" : "on disk"
  useLayoutEffect(() => {
    const parent = host.current!
    const editor = new EditorView({
      parent,
      state: file.editor ?? codeState(file.path, file.base, file.truncated),
      dispatchTransactions(transactions, instance) {
        instance.update(transactions)
        const state = instance.state
        if (transactions.some((t) => t.docChanged || t.selection)) {
          const edited = transactions.some((t) => t.docChanged)
          latest.current.patch(file.path, (f) => ({
            ...f, editor: state, revision: (f.revision ?? 0) + (edited ? 1 : 0),
          }))
        }
      },
    })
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
      const state = codeState(file.path, file.base, file.truncated)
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
        <span title={library ? "File library" : file.path}>
          <bdi>{tailOfPath(file.path)}</bdi>
        </span>
        {!library && workspaceForPath(spaces.linked, file.path) && <WatchButton spaces={spaces} path={file.path} />}
        <button onClick={() => view.current && openSearchPanel(view.current)}>Find</button>
        <button onClick={ask}>Ask in chat</button>
        <button
          className={canSave ? "primary" : "file-saved"}
          disabled={!canSave}
          onClick={save}
        >
          {saveLabel}
        </button>
      </div>
      {file.truncated && <div role="status">Preview only · this file exceeds the editing limit.</div>}
      {file.error && <div role="alert">{file.error}</div>}
      {file.incoming !== undefined && (
        <div role="alert">
          {library ? "Another window changed this file." : "Disk changed."} Your draft is preserved.
          <button onClick={() => setCompare(!compare)}>{compare ? "Hide saved version" : "Compare"}</button>
          <button
            onClick={() => {
              if (confirm("Replace your draft with the version " + location + "?")) {
                files.patch(file.path, (f) => resolveConflict(f, "reload"))
                view.current?.focus()
              }
            }}
          >
            {library ? "Reload saved" : "Reload disk"}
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
      <div className="code-host" data-editor-keys="" ref={host} />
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
  const [all, setAll] = useState(false)
  const { local, linked } = files.library
  const onOpen = () => { setAll(false); setDrawer(false) }
  function save() {
    if (file?.libraryVersion !== undefined && local && !file.incoming) {
      setAction({ kind: "saveAs", path: file.path })
    } else void files.save()
  }
  const selectedTab = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    setDrawer(false)
    const tab = selectedTab.current
    const list = tab?.parentElement
    const controls = list?.querySelector("nav")
    if (!tab || !list || !controls) return
    // The coding actions can resize the tab strip. Keep the selected name clear
    // of the sticky controls without moving the editor or scrolling the page.
    const reveal = () => {
      if (list.scrollWidth <= list.clientWidth) return
      const area = list.getBoundingClientRect()
      const left = getComputedStyle(controls).position === "sticky" ? controls.getBoundingClientRect().right : area.left
      const rect = tab.getBoundingClientRect()
      if (rect.left < left) list.scrollLeft += rect.left - left
      else if (rect.right > area.right) list.scrollLeft += Math.min(rect.right - area.right, rect.left - left)
    }
    reveal()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(reveal)
    for (const element of [list, controls, tab]) observer.observe(element)
    return () => observer.disconnect()
  }, [file?.path])
  return (
    <div
      className="files-pane"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "s") {
          e.preventDefault()
          save()
        }
        if (e.key === "Escape") {
          setDrawer(false)
        }
      }}
    >
      <div className="file-top">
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
            {local && <button className="file-open" aria-label="Add workspace" title="Add workspace"
              onClick={() => spaces.browse("dir")}>
              <FileGlyph kind="path" />{!file && "Add workspace"}
            </button>}
            {local && <button className="file-open" aria-label="Add file" title="Add file"
              onClick={() => spaces.browse("file")}>
              <FileGlyph kind="content" />{!file && "Add file"}
            </button>}
            <button
              type="button"
              title="New file"
              aria-label="New file"
              className="file-new"
              onClick={() => setAction({ kind: "file" })}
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
            <div key={f.path} ref={file === f ? selectedTab : undefined} className={file === f ? "active" : ""}>
              <button title={f.libraryVersion ? "Library · " + tailOfPath(f.path) : f.path} onClick={() => files.select(f.path)}>
                <strong data-language={languageOf(f.path)?.name} aria-hidden="true">
                  {languageOf(f.path)?.name[0]}
                </strong>
                {f.path.split("/").at(-1)}
                {changed(f) ? " •" : ""}
              </button>
              <button aria-label={"Close " + (f.libraryVersion ? tailOfPath(f.path) : f.path)} onClick={() => void files.close(f)}>
                ×
              </button>
            </div>
          ))}
        </div>
        {file && props.toolbar}
      </div>
      {action && (
        <FileActionDialog action={action} files={files} spaces={spaces} close={(changed) => {
          setAction(undefined)
          if (action.kind === "file" || action.kind === "saveAs") setAll(false)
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
            if (!el.closest("button, .file-library") && el.closest("[role=treeitem]:not([aria-expanded])")) setDrawer(false)
          }}
        >
          <nav className="file-views" aria-label="File views">
            <button aria-pressed={!all} onClick={() => setAll(false)}>Channel</button>
            <button aria-pressed={all} onClick={() => setAll(true)}>Library <small>{files.library.files.length}</small></button>
          </nav>
          {all ? <Library files={files} onOpen={onOpen} /> : (
            <>
              {(linked.length > 0 || (!spaces.linked.length && !props.entries.length)) &&
                <Library files={files} channel onOpen={onOpen} />}
              {local && <Explorer {...props} act={setAction} />}
            </>
          )}
        </aside>
        {file && (
          <section className="file-buffer">
            <Code key={file.path} file={file} files={files} ask={ask} spaces={spaces} save={save}
              host={props.host} extensions={props.extensions} />
          </section>
        )}
      </div>
    </div>
  )
}

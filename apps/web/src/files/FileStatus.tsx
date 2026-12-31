import { indentUnit } from "@codemirror/language"
import { useSyncExternalStore } from "react"
import { languageOf } from "./code"
import type { EditorHost } from "./editor-host"
import { type BufferState, changed } from "./file-buffers"
import type { Workspaces } from "./use-workspaces"

/** Keep editor position in the room footer, including while the dock shows output. */
export default function FileStatus({ file, host, spaces }: {
  file: BufferState
  host: EditorHost
  spaces: Workspaces
}) {
  const state = useSyncExternalStore(host.access.subscribe, host.state) ?? file.editor
  const head = state?.selection.main.head ?? 0
  const line = state?.doc.lineAt(head)
  const unit = state?.facet(indentUnit)
  const watch = spaces.watching(file.path)
  const saved = file.libraryVersion !== undefined ? "In library" : watch?.quiet ? "Watching quietly" : watch ? "Watching" : "On disk"
  const status = file.incoming ? "Review changes" : file.saveError ? "Save failed" : file.saving
    ? "Saving…" : changed(file) ? "Unsaved" : file.error ? "Unavailable" : saved
  return (
    <>
      <span className="file-language">{languageOf(file.path)?.name ?? "Plain text"}</span>
      <span className="file-saved-state">{status}</span>
      {state && unit && <span className="file-indent">{unit.startsWith("\t") ? "Tab size: " + state.tabSize : "Spaces: " + unit.length}</span>}
      <span className="file-cursor">Ln {line?.number ?? 1}, Col {head - (line?.from ?? 0) + 1}</span>
    </>
  )
}

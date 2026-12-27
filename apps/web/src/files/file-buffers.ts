import type { EditorState } from "@codemirror/state"
import { containsPath, libraryWorkspace, type FileReadReply, type LibraryFile } from "@duck/contracts"

type Snapshot = FileReadReply & { libraryVersion?: number }

export function librarySnapshot(file: LibraryFile & { text: string }, roomId: string): Snapshot {
  const { root, id } = libraryWorkspace(file, roomId)
  return { path: root, fileId: id, text: file.text, truncated: false, libraryVersion: file.version }
}

export type BufferState = {
  path: string
  fileId?: string
  /** Server version for the next optimistic write. The editor revision changes on each keystroke. */
  libraryVersion?: number
  suggestedFolder?: string
  revision?: number
  base: string
  editor?: EditorState
  truncated: boolean
  incoming?: Snapshot
  error?: string
  /** Routine reads must not erase a failed save before the user sees it. */
  saveError?: string
  saving?: boolean
}
export const contents = (file: BufferState) => file.editor?.sliceDoc() ?? file.base
export const changed = (file: BufferState) => contents(file) !== file.base

export function bufferOf(read: Snapshot, revision = 0): BufferState {
  const { path, fileId, text, truncated, libraryVersion } = read
  return { path, fileId, revision, base: text, truncated, libraryVersion }
}

export function fromStorage(file: BufferState, read: Snapshot): BufferState {
  if (file.saving) return file
  if ((read.libraryVersion ?? 0) < (file.incoming?.libraryVersion ?? file.libraryVersion ?? 0)) return file
  const replaced = !!read.fileId && !!file.fileId && file.fileId !== read.fileId
  if (changed(file)) {
    if (read.truncated) {
      return {
        ...file, incoming: undefined, saveError: undefined,
        error: "File grew beyond the edit limit. Keep a copy of your draft.",
      }
    }
    if (replaced || (read.text !== file.base && read.text !== contents(file))) {
      return { ...file, incoming: read, saveError: undefined, error: replaced ? "The file was replaced on disk." : undefined }
    }
  }
  if (!replaced && file.base === read.text && file.truncated === read.truncated) {
    const fileId = read.fileId ?? file.fileId
    return file.fileId === fileId && read.libraryVersion === file.libraryVersion && !file.incoming && !file.error
      ? file
      : { ...file, fileId, libraryVersion: read.libraryVersion, incoming: undefined, error: undefined }
  }
  return { ...bufferOf(read, (file.revision ?? 0) + 1), suggestedFolder: file.suggestedFolder }
}

/** Accept both the bytes and identity the user reviewed, even when only the inode changed. */
export function resolveConflict(file: BufferState, action: "keep" | "reload"): BufferState {
  const { incoming } = file
  if (!incoming) return file
  return {
    ...bufferOf(incoming, (file.revision ?? 0) + 1),
    fileId: incoming.fileId ?? file.fileId, suggestedFolder: file.suggestedFolder,
    editor: action === "keep" ? file.editor : undefined,
  }
}

export type Session = { tabs: BufferState[]; selected?: string; error?: string }

export function affected(file: BufferState, path: string) {
  return containsPath(path, file.path)
}

export function hasDraft(file: BufferState) {
  return file.saving || changed(file)
}

export function closeTab(session: Session, path: string): Session {
  const tabs = session.tabs.filter((item) => item.path !== path)
  return { ...session, tabs, selected: session.selected === path ? tabs.at(-1)?.path : session.selected }
}

/** Keep the same buffer through an in-app move, including another channel's open tabs. */
export function relocate(session: Session, path: string, to?: string): Session {
  let selected = session.selected
  const tabs = session.tabs.flatMap((file) => {
    if (!affected(file, path)) return [file]
    if (to) {
      const next = to + file.path.slice(path.length)
      if (selected === file.path) selected = next
      // A change of extension can change the editor language. Keep any edits made during the move.
      return [{ ...file, path: next, editor: changed(file) ? file.editor : undefined }]
    }
    if (hasDraft(file)) return [file]
    if (selected === file.path) selected = undefined
    return []
  })
  return { tabs, selected: selected ?? tabs.at(-1)?.path }
}

/** Network callbacks and a second keystroke can arrive before React re-renders.
 * Read and publish the immutable sessions synchronously for both consumers. */
export function fileBuffers() {
  type Rooms = Record<string, Session>
  let rooms: Rooms = {}
  const listeners = new Set<() => void>()
  const snapshot = () => rooms
  function update(change: (previous: Rooms) => Rooms) {
    const next = change(rooms)
    if (next === rooms) return
    rooms = next
    for (const listener of listeners) listener()
  }
  function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  return { snapshot, subscribe, update }
}

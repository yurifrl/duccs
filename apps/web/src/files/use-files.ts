import { containsPath, type FileReadReply } from "@duck/contracts"
import type { RequestFn } from "@duck/ui"
import { useEffect, useRef, useState } from "react"
import type { EditorState } from "@codemirror/state"

export type BufferState = {
  path: string
  fileId?: string
  revision?: number
  base: string
  editor?: EditorState
  truncated: boolean
  incoming?: FileReadReply
  error?: string
  /** Routine reads must not erase a failed save before the user sees it. */
  saveError?: string
  saving?: boolean
}
export const contents = (file: BufferState) => file.editor?.sliceDoc() ?? file.base
export const changed = (file: BufferState) => contents(file) !== file.base

export function fromDisk(file: BufferState, read: FileReadReply): BufferState {
  if (file.saving) return file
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
    return file.fileId === fileId && !file.incoming && !file.error
      ? file
      : { ...file, fileId, incoming: undefined, error: undefined }
  }
  return { path: file.path, fileId: read.fileId, revision: (file.revision ?? 0) + 1,
    base: read.text, truncated: read.truncated }
}

/** Accept both the bytes and identity that the user reviewed, even when only the inode changed. */
export function resolveConflict(file: BufferState, action: "keep" | "reload"): BufferState {
  const { incoming } = file
  if (!incoming) return file
  return {
    path: file.path, fileId: incoming.fileId ?? file.fileId, base: incoming.text, truncated: incoming.truncated,
    revision: (file.revision ?? 0) + 1, editor: action === "keep" ? file.editor : undefined,
  }
}

type Session = { tabs: BufferState[]; selected?: string; error?: string }
const empty: Session = { tabs: [] }

function affected(file: BufferState, path: string) {
  return containsPath(path, file.path)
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
    if (file.saving || changed(file)) return [file]
    if (selected === file.path) selected = undefined
    return []
  })
  return { tabs, selected: selected ?? tabs.at(-1)?.path }
}

// Keep drafts across room, page and tab changes. Never persist source text in browser storage.
export function useFiles(request: RequestFn, room: string | undefined, visible: boolean) {
  const [rooms, setRooms] = useState<Record<string, Session>>({})
  const id = room ?? ""
  const session = rooms[id] ?? empty
  const current = session.tabs.find((f) => f.path === session.selected)
  const opening = useRef(0)
  const pending = useRef(new Set<string>())
  function update(change: (s: Session) => Session) {
    setRooms((all) => ({ ...all, [id]: change(all[id] ?? empty) }))
  }
  function patch(path: string, change: (f: BufferState) => BufferState) {
    update((s) => ({
      ...s,
      tabs: s.tabs.map((f) => {
        if (f.path !== path) return f
        const next = change(f)
        // Undo can return to the saved version before or after the failure arrives.
        return next.saveError && !changed(next) ? { ...next, saveError: undefined } : next
      }),
    }))
  }
  function report(error?: string) {
    update((s) => ({ ...s, error }))
  }
  function select(path: string) {
    opening.current++
    update((s) => ({ ...s, selected: path, error: undefined }))
  }
  function hasDraft(path: string, roomId?: string) {
    return Object.entries(rooms).some(([key, value]) =>
      (!roomId || key === roomId) && value.tabs.some((file) =>
        affected(file, path) && (file.saving || changed(file))))
  }
  function moved(path: string, to?: string, roomId?: string) {
    opening.current++
    setRooms((all) => Object.fromEntries(Object.entries(all).map(([key, value]) =>
      [key, (!roomId || key === roomId) && value.tabs.some((file) => affected(file, path))
        ? relocate(value, path, to) : value],
    )))
  }
  async function open(path: string, create = false): Promise<string | undefined> {
    if (!room) return "Open a channel first."
    if (!create && session.tabs.some((f) => f.path === path)) {
      select(path)
      return
    }
    const ticket = ++opening.current
    const read = create
      ? await request("file.write", { roomId: id, path, text: "", expected: null })
      : await request("file.read", { roomId: id, path })
    if (!read.ok) {
      if (!create) report(read.error.message)
      return read.error.message
    }
    const payload = read.payload
    const file = {
      path: payload.path,
      fileId: "fileId" in payload ? payload.fileId : undefined,
      revision: 0,
      base: "text" in payload ? payload.text : "",
      truncated: "truncated" in payload && payload.truncated,
    }
    update((s) => ({
      ...s,
      error: undefined,
      selected: ticket === opening.current ? file.path : s.selected,
      tabs: s.tabs.some((f) => f.path === file.path) ? s.tabs : [...s.tabs, file],
    }))
  }
  function close(f: BufferState) {
    if (f.saving || (changed(f) && !window.confirm("Discard the unsaved edits to " + f.path + "?"))) return
    update((s) => {
      const tabs = s.tabs.filter((item) => item.path !== f.path)
      return { ...s, tabs, selected: s.selected === f.path ? tabs.at(-1)?.path : s.selected }
    })
  }
  async function save() {
    if (
      !current ||
      current.truncated ||
      current.incoming !== undefined ||
      !changed(current) ||
      pending.current.has(current.path)
    )
      return
    const { path, base } = current
    const text = contents(current)
    pending.current.add(path)
    patch(path, (f) => ({ ...f, saving: true, saveError: undefined }))
    try {
      const reply = await request("file.write", { roomId: id, path, text, expected: base })
      if (!reply.ok) patch(path, (f) => ({ ...f, saveError: reply.error.message }))
      else patch(path, (f) => ({ ...f, base: text, error: undefined, incoming: undefined }))
    } finally {
      pending.current.delete(path)
      patch(path, (f) => ({ ...f, saving: false }))
    }
  }
  const path = current?.path
  const base = current?.base
  const fileId = current?.fileId
  useEffect(() => {
    if (!path || !visible) return
    let active = true
    let reading = false
    async function refresh(target: string) {
      if (reading || document.hidden || pending.current.has(target)) return
      reading = true
      try {
        const result = await request("file.read", { roomId: id, path: target })
        if (!active) return
        patch(target, (f) =>
          f.base !== base || f.fileId !== fileId || f.saving
            ? f
            : result.ok
            ? fromDisk(f, result.payload)
            : { ...f, error: result.error.message },
        )
      } finally {
        reading = false
      }
    }
    const poll = () => void refresh(path)
    poll()
    const timer = setInterval(poll, 2000)
    window.addEventListener("focus", poll)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener("focus", poll)
    }
  }, [id, visible, path, base, fileId, request])
  const dirty = Object.values(rooms).some((s) => s.tabs.some(changed))
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  return { ...session, current, open, select, close, save, patch, report, hasDraft, moved }
}
export type Files = ReturnType<typeof useFiles>

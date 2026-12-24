import type { FileReadReply } from "@duck/contracts"
import type { RequestFn } from "@duck/ui"
import { useEffect, useRef, useState } from "react"
import type { EditorState } from "@codemirror/state"

export type BufferState = {
  path: string
  base: string
  editor?: EditorState
  truncated: boolean
  incoming?: string
  error?: string
  saving?: boolean
}
export const contents = (file: BufferState) => file.editor?.sliceDoc() ?? file.base
export const changed = (file: BufferState) => contents(file) !== file.base

export function fromDisk(file: BufferState, read: FileReadReply): BufferState {
  if (file.saving) return file
  if (file.base === read.text && file.truncated === read.truncated) {
    return file.incoming === undefined && !file.error
      ? file
      : { ...file, incoming: undefined, error: undefined }
  }
  if (changed(file)) {
    if (read.truncated)
      return { ...file, error: "File grew beyond the edit limit. Keep a copy of your draft." }
    if (contents(file) !== read.text) return { ...file, incoming: read.text, error: undefined }
  }
  return { path: file.path, base: read.text, truncated: read.truncated }
}

type Session = { tabs: BufferState[]; selected?: string; error?: string }
const empty: Session = { tabs: [] }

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
    update((s) => ({ ...s, tabs: s.tabs.map((f) => (f.path === path ? change(f) : f)) }))
  }
  function report(error?: string) {
    update((s) => ({ ...s, error }))
  }
  function select(path: string) {
    opening.current++
    update((s) => ({ ...s, selected: path, error: undefined }))
  }
  async function open(path: string, create = false) {
    if (!create && session.tabs.some((f) => f.path === path)) return select(path)
    const ticket = ++opening.current
    const read = create
      ? await request("file.write", { path, text: "", expected: null })
      : await request("file.read", { path })
    if (!read.ok) return report(read.error.message)
    const payload = read.payload
    const file = {
      path: payload.path,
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
    patch(path, (f) => ({ ...f, saving: true }))
    try {
      const reply = await request("file.write", { path, text, expected: base })
      if (!reply.ok) report(reply.error.message)
      else {
        patch(path, (f) => ({ ...f, base: text, error: undefined, incoming: undefined }))
        report()
      }
    } finally {
      pending.current.delete(path)
      patch(path, (f) => ({ ...f, saving: false }))
    }
  }
  const path = current?.path
  const base = current?.base
  useEffect(() => {
    if (!path || !visible) return
    let active = true
    let reading = false
    async function refresh(target: string) {
      if (reading || document.hidden || pending.current.has(target)) return
      reading = true
      try {
        const result = await request("file.read", { path: target })
        if (!active) return
        patch(target, (f) =>
          f.base !== base || f.saving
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
  }, [id, visible, path, base, request])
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
  return { ...session, current, open, select, close, save, patch, report }
}
export type Files = ReturnType<typeof useFiles>

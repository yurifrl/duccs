import {
  libraryFileId, libraryPath, libraryWorkspace, type LibraryFile,
} from "@duck/contracts"
import type { RequestFn } from "@duck/ui"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import { bufferSaves } from "./autosave"
import {
  affected, bufferOf, changed, closeTab, contents, fileBuffers, fromStorage, hasDraft as pending,
  librarySnapshot, relocate, type BufferState, type Session,
} from "./file-buffers"

const empty: Session = { tabs: [] }

// Keep drafts across room, page and tab changes. Never persist source text in browser storage.
export function useFiles(
  request: RequestFn,
  room: string | undefined,
  visible: boolean,
  mode: "local" | "production" = "local",
  files: readonly LibraryFile[] = [],
) {
  const [buffers] = useState(fileBuffers)
  const [saves] = useState(bufferSaves)
  const rooms = useSyncExternalStore(buffers.subscribe, buffers.snapshot, buffers.snapshot)
  const id = room ?? ""
  const session = rooms[id] ?? empty
  const current = session.tabs.find((f) => f.path === session.selected)
  const opening = useRef(0)
  const previous = useRef(files)
  const local = mode === "local"
  const linked = files.filter((file) => file.roomIds.includes(id))
  const key = (path: string) => JSON.stringify([id, path])
  const latest = (path: string) => buffers.snapshot()[id]?.tabs.find((f) => f.path === path)

  useEffect(() => saves.clear, [saves])

  function update(change: (s: Session) => Session) {
    buffers.update((all) => ({ ...all, [id]: change(all[id] ?? empty) }))
  }
  function patch(path: string, change: (f: BufferState) => BufferState) {
    const file = latest(path)
    if (!file) return
    let next = change(file)
    if (next === file) return
    // Linking a channel advances the file version, even when the text did
    // not change. A retained draft can resume only after rereading its base.
    const metadataOnly = next.libraryVersion !== undefined && file.libraryVersion !== next.libraryVersion &&
      file.base === next.base
    const edited = file.editor?.doc !== next.editor?.doc || (file.incoming && !next.incoming) || metadataOnly
    // Undo can return to the saved version before or after the failure arrives.
    if (next.saveError && (!changed(next) || (edited && next.libraryVersion))) next = { ...next, saveError: undefined }
    if (edited && next.libraryVersion !== undefined) {
      if (changed(next) && !next.incoming) saves.schedule(key(path), () => write(path))
      else saves.cancel(key(path))
    }
    update((s) => ({ ...s, tabs: s.tabs.map((f) => f === file ? next : f) }))
  }
  function report(error?: string) {
    update((s) => ({ ...s, error }))
  }
  function select(path: string) {
    opening.current++
    update((s) => ({ ...s, selected: path, error: undefined }))
  }
  function hasDraft(path: string, roomId?: string) {
    return Object.entries(buffers.snapshot()).some(([key, value]) =>
      (!roomId || key === roomId) && value.tabs.some((file) => affected(file, path) && pending(file)))
  }
  function moved(path: string, to?: string, roomId?: string) {
    opening.current++
    buffers.update((all) => Object.fromEntries(Object.entries(all).map(([key, value]) =>
      [key, (!roomId || key === roomId) && value.tabs.some((file) => affected(file, path))
        ? relocate(value, path, to) : value],
    )))
  }
  function show(file: BufferState, ticket: number) {
    update((s) => ({
      ...s,
      error: undefined,
      selected: ticket === opening.current ? file.path : s.selected,
      tabs: s.tabs.some((f) => f.path === file.path) ? s.tabs : [...s.tabs, file],
    }))
  }
  async function read(path: string) {
    const fileId = libraryFileId(path)
    if (fileId) {
      const result = await request("library.read", { roomId: id, id: fileId })
      if (!result.ok) return result
      const payload = librarySnapshot(result.payload, id)
      if (payload.path === path) return { ok: true as const, payload }
    } else if (local) return request("file.read", { roomId: id, path })
    return { ok: false as const, error: { code: "invalid", message: "Select a file linked to this channel." } }
  }
  async function open(path: string): Promise<string | undefined> {
    if (!room) return "Open a channel first."
    if (latest(path)) {
      select(path)
      return
    }
    const ticket = ++opening.current
    const result = await read(path)
    if (!result.ok) {
      report(result.error.message)
      return result.error.message
    }
    show(bufferOf(result.payload), ticket)
  }
  async function close(file: BufferState) {
    const { path } = file
    if (file.libraryVersion !== undefined && pending(file) && !file.incoming && !file.saveError) {
      await flush([path])
    }
    const last = latest(path)
    if (!last || last.saving) return
    if (changed(last) && !window.confirm("Discard the unsaved edits to " + path.split("/").at(-1) + "?")) return
    saves.cancel(key(path))
    update((s) => closeTab(s, path))
  }

  /** Re-read exactly the version we started comparing. An acknowledgement or
   * manual conflict resolution that arrived meanwhile takes precedence. */
  async function refresh(file: BufferState, signal?: AbortSignal) {
    const { path, base, fileId, libraryVersion } = file
    const result = await read(path)
    if (signal?.aborted) return
    if (!result.ok && libraryVersion !== undefined && result.error.code === "forbidden" && latest(path) === file && !pending(file)) {
      moved(path, undefined, id)
      return
    }
    patch(path, (f) => {
      if (f.base !== base || f.fileId !== fileId || f.libraryVersion !== libraryVersion || f.saving) return f
      return result.ok ? fromStorage(f, result.payload) : { ...f, error: result.error.message }
    })
  }

  /** Only a database tab drains edits made while the preceding save was in flight.
   * A disk save always covers exactly the text the user chose to save. */
  async function write(path: string): Promise<boolean> {
    const fileId = libraryFileId(path)
    for (;;) {
      const file = latest(path)
      if (!file) return true
      if (file.truncated || file.incoming || file.saving) return false
      if (!changed(file)) return !file.error
      const { base, libraryVersion } = file
      if ((!fileId && !local) || (!!fileId !== (libraryVersion !== undefined))) return false
      const text = contents(file)
      patch(path, (f) => ({ ...f, saving: true, saveError: undefined }))
      const reply = fileId && libraryVersion !== undefined
        ? await request("library.write", { roomId: id, id: fileId, text, expectedVersion: libraryVersion })
        : await request("file.write", { roomId: id, path, text, expected: base })
      if (!reply.ok) {
        patch(path, (f) => ({ ...f, saving: false, saveError: reply.error.message }))
        if (fileId && reply.error.code === "stale") await refresh(file)
        return false
      }
      const version = "version" in reply.payload ? reply.payload.version : undefined
      patch(path, (f) => ({ ...f, base: text, libraryVersion: version, saving: false, error: undefined, incoming: undefined }))
      if (!fileId) return true
    }
  }
  // Sending a mention must not race a debounced save. Disk files retain manual save semantics.
  async function flush(paths: readonly string[]) {
    const targets = [...new Set(paths)].filter((path) => libraryFileId(path) && latest(path))
    const results = await Promise.all(targets.map((path) => saves.flush(key(path), () => write(path))))
    return results.every(Boolean)
  }
  async function save() {
    if (current) await saves.flush(key(current.path), () => write(current.path))
  }

  async function create(name: string, suggestedFolder?: string) {
    if (!room) return "Open a channel first."
    const ticket = ++opening.current
    const reply = await request("library.create", { roomId: id, name })
    if (!reply.ok) return reply.error.message
    show({ ...bufferOf(librarySnapshot({ ...reply.payload, text: "" }, room)), suggestedFolder }, ticket)
  }
  async function link(file: LibraryFile, attached: boolean) {
    if (!room) return "Open a channel first."
    const path = libraryPath(file)
    if (!attached && hasDraft(path)) return "Save or close the pending edits first."
    const result = await request("library.link", { roomId: id, id: file.id, attached, expectedVersion: file.version })
    if (!result.ok) return result.error.message
    if (!attached) moved(path, undefined, id)
    else return open(path)
  }
  async function remove(file: LibraryFile) {
    const path = libraryPath(file)
    if (hasDraft(path)) return "Save or close the pending edits first."
    const result = await request("library.delete", { id: file.id, expectedVersion: file.version })
    if (!result.ok) return result.error.message
    moved(path)
  }
  async function saveAs(path: string, destination: string) {
    const fileId = libraryFileId(path)
    if (!local || !fileId || !room) return "Only local drafts can be saved to disk."
    if (hasDraft(destination)) return "There are pending edits at that path."
    if (!await flush([path])) return "Resolve the pending edits before saving to disk."
    const draft = latest(path)
    if (!draft?.libraryVersion) return "Reopen the draft before saving to disk."
    patch(path, (f) => ({ ...f, saving: true }))
    const result = await request("library.saveAs", {
      roomId: id, id: fileId, path: destination, expectedVersion: draft.libraryVersion,
    })
    if (!result.ok) {
      patch(path, (f) => ({ ...f, saving: false }))
      return result.error.message
    }
    saves.cancel(key(path))
    update((s) => {
      const next = closeTab(s, result.payload.path)
      return {
        ...next, selected: s.selected === path ? result.payload.path : next.selected,
        tabs: next.tabs.map((file) => file.path !== path ? file : {
          path: result.payload.path, base: draft.base, truncated: false,
          editor: changed(file) ? file.editor : undefined, revision: file.revision,
        }),
      }
    })
  }

  // A link removed in another window invalidates every clean tab in that
  // channel. A draft remains available to copy, or to compare after relinking.
  useEffect(() => {
    const now = new Map(files.map((file) => [file.id, file]))
    for (const file of previous.current) {
      const updated = now.get(file.id)
      if (updated?.version === file.version) continue
      const path = libraryPath(file)
      for (const roomId of file.roomIds) {
        if (updated?.roomIds.includes(roomId)) continue
        const held = buffers.snapshot()[roomId]?.tabs.find((tab) => tab.path === path)
        if (held && !pending(held)) moved(path, undefined, roomId)
      }
    }
    previous.current = files
  }, [files])

  const path = current?.path
  const version = current?.libraryVersion
  const savingDraft = version !== undefined && current?.saving
  const published = version === undefined ? undefined : linked.find((file) => libraryPath(file) === path)?.version
  useEffect(() => {
    if (!current || !visible) return
    const task = new AbortController()
    if (version !== undefined) {
      // The metadata patch is the invalidation signal. Never poll database files.
      if (!savingDraft && published !== undefined && published > version) void refresh(current, task.signal)
      return () => task.abort()
    }
    if (!local) return
    let reading = false
    const poll = async () => {
      const target = latest(current.path)
      if (reading || document.hidden || !target || target.saving) return
      reading = true
      try {
        await refresh(target, task.signal)
      } finally {
        reading = false
      }
    }
    void poll()
    const timer = setInterval(poll, 2000)
    window.addEventListener("focus", poll)
    return () => {
      task.abort()
      clearInterval(timer)
      window.removeEventListener("focus", poll)
    }
  }, [id, visible, local, path, version, published, savingDraft, request])

  const dirty = Object.values(rooms).some((s) => s.tabs.some(pending))
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  const workspaces = linked.map((file) => libraryWorkspace(file, id))
  const library = { files, linked, workspaces, local, room, create, link, remove, saveAs }
  return { ...session, current, open, select, close, save, patch, report, hasDraft, moved, library, flush }
}
export type Files = ReturnType<typeof useFiles>

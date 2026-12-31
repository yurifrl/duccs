import { expect, test } from "bun:test"
import { EditorState } from "@codemirror/state"
import { libraryPath, type LibraryFile } from "@duck/contracts"
import { act, createElement } from "react"
import { changed, contents, fromStorage, relocate, resolveConflict, type BufferState } from "./file-buffers"
import { useFiles, type Files } from "./use-files"

const file: BufferState = { path: "/app/main.c", base: "original", truncated: false }
const draft = { ...file, editor: EditorState.create({ doc: "my edits" }) }

test("external edits update a clean buffer but never replace the current draft", () => {
  const read = { path: file.path, text: "from disk", truncated: false }
  expect(contents(fromStorage(file, read))).toBe("from disk")
  const conflict = fromStorage(draft, read)
  expect(conflict.incoming?.text).toBe("from disk")
  expect(contents(conflict)).toBe("my edits")
  expect(changed(conflict)).toBe(true)
  expect(changed(fromStorage(conflict, { ...read, text: "my edits" }))).toBe(false)
  expect(fromStorage(conflict, { ...read, text: file.base }).incoming).toBeUndefined()
  expect(fromStorage(draft, { ...read, truncated: true }).error).toContain("draft")
})

test("a save failure belongs to its draft until the disk comparison supersedes it", () => {
  const failed = { ...draft, saveError: "Save refused" }
  const read = { path: file.path, text: file.base, truncated: false }
  expect(fromStorage(failed, read).saveError).toBe(failed.saveError)

  const conflict = fromStorage(failed, { ...read, text: "another writer" })
  expect(conflict.saveError).toBeUndefined()
  expect(conflict.incoming?.text).toBe("another writer")
  const kept = resolveConflict(conflict, "keep")
  expect(kept.saveError).toBeUndefined()
  expect(kept.base).toBe("another writer")
  expect(contents(kept)).toBe("my edits")
  const reloaded = resolveConflict(conflict, "reload")
  expect(reloaded.saveError).toBeUndefined()
  expect(contents(reloaded)).toBe("another writer")
  expect(fromStorage(failed, { ...read, truncated: true }).saveError).toBeUndefined()
})

test("acknowledging a replacement updates identity, including when the disk bytes did not change", () => {
  const read = { path: file.path, fileId: "replacement", text: file.base, truncated: false }
  const original = { ...draft, fileId: "original", revision: 5 }
  const conflict = fromStorage(original, read)
  expect(conflict.fileId).toBe(original.fileId)
  expect(conflict.error).toContain("replaced")
  const kept = resolveConflict(conflict, "keep")
  expect(kept.fileId).toBe(read.fileId)
  expect(kept.editor).toBe(original.editor)
  expect(kept.revision).toBe(6)
  expect(kept.error).toBeUndefined()
  expect(fromStorage(kept, read)).toBe(kept)
  const loaded = resolveConflict(conflict, "reload")
  expect(loaded.fileId).toBe(read.fileId)
  expect(contents(loaded)).toBe(file.base)
  expect(changed(loaded)).toBe(false)
  expect(fromStorage(loaded, read)).toBe(loaded)
  const large = fromStorage(conflict, { ...read, truncated: true })
  expect(large.incoming).toBeUndefined()
  expect(resolveConflict(large, "reload").editor).toBe(original.editor)
})

test("moving a folder keeps selection and unsaved edits, and does not touch a sibling prefix", () => {
  const other = { ...file, path: "/app2/main.c" }
  const moved = relocate({ selected: draft.path, tabs: [draft, other] }, "/app", "/code")
  expect(moved.selected).toBe("/code/main.c")
  expect(moved.tabs[0]).toEqual({ ...draft, path: "/code/main.c" })
  expect(moved.tabs[1]).toBe(other)
  expect(relocate(moved, "/code").tabs).toEqual(moved.tabs)
  expect(relocate({ selected: file.path, tabs: [file, other] }, "/app"))
    .toEqual({ selected: other.path, tabs: [other] })
})

async function withFiles(
  request: (command: string, payload: object) => Promise<unknown>,
  check: (files: () => Files, show: (room: string, files?: LibraryFile[]) => Promise<void>) => Promise<void>,
  options?: { mode: "local" | "production"; files: LibraryFile[] },
) {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  const previous = Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT")
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  const { createRoot } = await import("react-dom/client")
  const root = createRoot(document.createElement("div"))
  let files!: Files
  function Host({ room, library }: { room: string; library?: LibraryFile[] }) {
    files = useFiles(request as Parameters<typeof useFiles>[0], room, true, options?.mode, library)
    return null
  }
  async function show(room: string, library = options?.files) {
    await act(async () => root.render(createElement(Host, { room, library })))
  }
  try {
    await show("room")
    if (!options) await act(async () => { await files.open(file.path) })
    await check(() => files, show)
  } finally {
    await act(async () => root.unmount())
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", previous)
    await GlobalRegistrator.unregister()
  }
}

test("Undo retires a save refusal even when the refusal arrives after the undo", async () => {
  const disk = { ok: true, payload: { path: file.path, text: file.base, truncated: false } }
  const refused = { ok: false, error: { message: "Read only" } }
  const late = Promise.withResolvers<typeof refused>()
  let writes = 0
  await withFiles(async (command) => {
    if (command === "file.read") return disk
    return ++writes === 1 ? refused : late.promise
  }, async (files) => {
    const edit = (editor?: EditorState) => act(async () => {
      files().patch(file.path, (f) => ({ ...f, editor }))
    })
    await edit(draft.editor)
    await act(async () => files().save())
    expect(files().current?.saveError).toBe("Read only")
    expect(files().error).toBeUndefined()
    await edit()
    expect(files().current?.saveError).toBeUndefined()

    await edit(draft.editor)
    let pending!: Promise<void>
    await act(async () => { pending = files().save() })
    await edit()
    await act(async () => {
      late.resolve(refused)
      await pending
    })
    expect(files().current?.saveError).toBeUndefined()
    expect(files().current?.saving).toBe(false)
  })
})

test("a late poll cannot reverse an acknowledged replacement with identical text", async () => {
  const version = (fileId: string) => ({ ok: true, payload: { path: file.path, text: file.base, truncated: false, fileId } })
  const late = Promise.withResolvers<ReturnType<typeof version>>()
  let reads = 0
  await withFiles(async () => {
    if (++reads === 1) return version("original")
    if (reads === 2) return late.promise
    return version("replacement")
  }, async (files) => {
    expect(reads).toBe(2)
    await act(async () => {
      files().patch(file.path, (f) => fromStorage({ ...f, editor: draft.editor }, version("replacement").payload))
    })
    await act(async () => files().patch(file.path, (f) => resolveConflict(f, "keep")))
    await act(async () => { late.resolve(version("original")) })
    expect(files().current?.fileId).toBe("replacement")
    expect(files().current?.incoming).toBeUndefined()
    expect(contents(files().current!)).toBe("my edits")
  })
})

const one: LibraryFile = { id: crypto.randomUUID(), name: "main.c", roomIds: ["room"], version: 7 }
const two: LibraryFile = { ...one, id: crypto.randomUUID(), name: "copy.c" }
const path = libraryPath(one)
const production = { mode: "production" as const, files: [one, two] }
const ok = (payload: unknown) => ({ ok: true, payload })
function edit(files: Files, text: string, target = path) {
  files.patch(target, (file) => ({ ...file, editor: EditorState.create({ doc: text }) }))
}

test("database autosave follows its original tab across channel switches and coalesces edits", async () => {
  const saved = Promise.withResolvers<void>()
  const calls: unknown[] = []
  await withFiles(async (name, payload) => {
    calls.push([name, payload])
    if (name === "library.create") return ok(one)
    saved.resolve()
    return ok({ ...one, version: 10 })
  }, async (files, show) => {
    await act(async () => { await files().library.create(one.name) })
    await act(async () => { edit(files(), "a"); edit(files(), "ab"); edit(files(), "abc") })
    await show("other")
    expect(files().current).toBeUndefined()
    await act(async () => saved.promise)
    expect(calls).toEqual([
      ["library.create", { roomId: "room", name: one.name }],
      ["library.write", { id: one.id, roomId: "room", expectedVersion: 7, text: "abc" }],
    ])
    await show("room")
    expect(files().current).toMatchObject({ libraryVersion: 10, base: "abc" })
    expect(files().hasDraft(path)).toBe(false)
  }, production)
})

test("mentioning a file or closing its tab waits for queued saves, including edits made during a write", async () => {
  const first = Promise.withResolvers<ReturnType<typeof ok>>()
  const writes: object[] = []
  await withFiles(async (name, payload) => {
    if (name === "library.create") return ok(one)
    expect(name).toBe("library.write")
    writes.push(payload)
    return writes.length === 1 ? first.promise : ok({ ...one, version: 12 })
  }, async (files) => {
    let sharing!: Promise<boolean>
    let closing!: Promise<void>
    await act(async () => {
      await files().library.create(one.name)
      edit(files(), "first")
      sharing = files().flush([path, path])
    })
    await act(async () => {
      edit(files(), "latest")
      closing = files().close(files().current!)
    })
    expect(writes.length).toBe(1)
    expect(files().current?.saving).toBe(true)
    await act(async () => {
      first.resolve(ok({ ...one, version: 11 }))
      expect(await sharing).toBe(true)
      await closing
    })
    expect(writes).toEqual([
      { id: one.id, roomId: "room", expectedVersion: 7, text: "first" },
      { id: one.id, roomId: "room", expectedVersion: 11, text: "latest" },
    ])
    expect(files().tabs).toEqual([])
  }, production)
})

test("independent database files save concurrently and never fall through to disk", async () => {
  const gate = Promise.withResolvers<void>()
  const writes: object[] = []
  await withFiles(async (name, payload) => {
    const file = "id" in payload && payload.id === one.id ? one : two
    if (name === "library.read") return ok({ ...file, text: "" })
    expect(name).toBe("library.write")
    writes.push(payload)
    await gate.promise
    return ok({ ...file, version: 8 })
  }, async (files) => {
    const next = libraryPath(two)
    let saving!: Promise<boolean>
    await act(async () => {
      expect(await files().open("/etc/passwd")).toContain("linked")
      await Promise.all([files().open(path), files().open(next)])
      edit(files(), "a")
      edit(files(), "b", next)
      saving = files().flush([path, next])
    })
    expect(writes.length).toBe(2)
    await act(async () => { gate.resolve(); expect(await saving).toBe(true) })
    expect(files().tabs.map((file) => file.base)).toEqual(["a", "b"])
    expect(await files().library.saveAs(path, "/disk")).toContain("Only local")
  }, production)
})

test("a metadata change compares a stale draft without posting it or discarding either version", async () => {
  const fresh = { ...one, version: 12 }
  const writes: object[] = []
  await withFiles(async (name, payload) => {
    if (name === "library.create") return ok(one)
    if (name === "library.read") return ok({ ...fresh, text: "other" })
    writes.push(payload)
    return ok({ ...one, version: 13 })
  }, async (files, show) => {
    await act(async () => {
      await files().library.create(one.name)
      edit(files(), "mine")
    })
    await show("room", [fresh])
    expect(files().current?.incoming?.text).toBe("other")
    expect(contents(files().current!)).toBe("mine")
    expect(await files().flush([path])).toBe(false)
    expect(writes.length).toBe(0)
    await act(async () => {
      files().patch(path, (f) => resolveConflict(f, "keep"))
      await files().save()
    })
    expect(writes).toEqual([{ roomId: "room", id: one.id, text: "mine", expectedVersion: 12 }])
    expect(files().current?.base).toBe("mine")
    expect(files().current?.incoming).toBeUndefined()
  }, production)
})

test("a second window can unlink a pending edit and relinking resumes autosave only after comparing versions", async () => {
  const removed = { ...one, version: 8, roomIds: [] }
  const linked = { ...one, version: 9 }
  const writes: object[] = []
  const saved = Promise.withResolvers<void>()
  await withFiles(async (name, payload) => {
    if (name === "library.create") return ok(one)
    if (name === "library.link") return ok(linked)
    if (name === "library.read") return ok({ ...linked, text: "" })
    expect(name).toBe("library.write")
    writes.push(payload)
    if (writes.length === 1) return { ok: false, error: { code: "forbidden", message: "Unlinked" } }
    saved.resolve()
    return ok({ ...one, version: 10 })
  }, async (files, show) => {
    await act(async () => {
      await files().library.create(one.name)
      edit(files(), "in progress")
      expect(await files().library.link(one, false)).toContain("pending edits")
    })
    await show("room", [removed])
    await act(async () => { expect(await files().flush([path])).toBe(false) })
    expect(contents(files().current!)).toBe("in progress")
    expect(files().current?.saveError).toBe("Unlinked")
    await act(async () => { expect(await files().library.link(removed, true)).toBeUndefined() })
    await show("room", [linked])
    await act(async () => saved.promise)
    expect(writes.at(-1)).toEqual({ roomId: "room", id: one.id, text: "in progress", expectedVersion: 9 })
    expect(files().current?.base).toBe("in progress")
    expect(files().current?.saveError).toBeUndefined()
  }, production)
})

test("a local draft moves to the chosen path only after publication succeeds", async () => {
  const calls: [string, object][] = []
  const target = "/app/main.c"
  let publish = false
  await withFiles(async (name, payload) => {
    calls.push([name, payload])
    if (name === "library.create") return ok(one)
    if (name === "library.write") return ok({ ...one, version: 9 })
    if (name === "file.read") return ok({ path: target, text: "edited", fileId: "inode", truncated: false })
    expect(name).toBe("library.saveAs")
    return publish ? ok({ path: target, bytes: 6 }) : { ok: false, error: { message: "Path exists" } }
  }, async (files) => {
    await act(async () => {
      await files().library.create(one.name, "/app")
      edit(files(), "edited")
      expect(await files().library.saveAs(path, target)).toBe("Path exists")
    })
    expect(files().current).toMatchObject({ path, base: "edited", libraryVersion: 9, suggestedFolder: "/app" })
    expect(calls.map(([name]) => name)).toEqual(["library.create", "library.write", "library.saveAs"])
    publish = true
    await act(async () => { await files().library.saveAs(path, target) })
    expect(calls.at(-2)).toEqual(["library.saveAs", { roomId: "room", id: one.id, expectedVersion: 9, path: target }])
    expect(files().current).toMatchObject({ path: target, base: "edited", fileId: "inode" })
    expect(files().current?.libraryVersion).toBeUndefined()
  }, { mode: "local", files: [one] })
})

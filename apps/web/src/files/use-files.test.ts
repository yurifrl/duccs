import { expect, test } from "bun:test"
import { EditorState } from "@codemirror/state"
import { act, createElement } from "react"
import { changed, contents, fromDisk, relocate, resolveConflict, useFiles, type BufferState, type Files } from "./use-files"

const file: BufferState = { path: "/app/main.c", base: "original", truncated: false }
const draft = { ...file, editor: EditorState.create({ doc: "my edits" }) }

test("external edits update a clean buffer but never replace the current draft", () => {
  const read = { path: file.path, text: "from disk", truncated: false }
  expect(contents(fromDisk(file, read))).toBe("from disk")
  const conflict = fromDisk(draft, read)
  expect(conflict.incoming?.text).toBe("from disk")
  expect(contents(conflict)).toBe("my edits")
  expect(changed(conflict)).toBe(true)
  expect(changed(fromDisk(conflict, { ...read, text: "my edits" }))).toBe(false)
  expect(fromDisk(conflict, { ...read, text: file.base }).incoming).toBeUndefined()
  expect(fromDisk(draft, { ...read, truncated: true }).error).toContain("draft")
})

test("a save failure belongs to its draft until the disk comparison supersedes it", () => {
  const failed = { ...draft, saveError: "Save refused" }
  const read = { path: file.path, text: file.base, truncated: false }
  expect(fromDisk(failed, read).saveError).toBe(failed.saveError)

  const conflict = fromDisk(failed, { ...read, text: "another writer" })
  expect(conflict.saveError).toBeUndefined()
  expect(conflict.incoming?.text).toBe("another writer")
  const kept = resolveConflict(conflict, "keep")
  expect(kept.saveError).toBeUndefined()
  expect(kept.base).toBe("another writer")
  expect(contents(kept)).toBe("my edits")
  const reloaded = resolveConflict(conflict, "reload")
  expect(reloaded.saveError).toBeUndefined()
  expect(contents(reloaded)).toBe("another writer")
  expect(fromDisk(failed, { ...read, truncated: true }).saveError).toBeUndefined()
})

test("acknowledging a replacement updates identity, including when the disk bytes did not change", () => {
  const read = { path: file.path, fileId: "replacement", text: file.base, truncated: false }
  const original = { ...draft, fileId: "original", revision: 5 }
  const conflict = fromDisk(original, read)
  expect(conflict.fileId).toBe(original.fileId)
  expect(conflict.error).toContain("replaced")
  const kept = resolveConflict(conflict, "keep")
  expect(kept.fileId).toBe(read.fileId)
  expect(kept.editor).toBe(original.editor)
  expect(kept.revision).toBe(6)
  expect(kept.error).toBeUndefined()
  expect(fromDisk(kept, read)).toBe(kept)
  const loaded = resolveConflict(conflict, "reload")
  expect(loaded.fileId).toBe(read.fileId)
  expect(contents(loaded)).toBe(file.base)
  expect(changed(loaded)).toBe(false)
  expect(fromDisk(loaded, read)).toBe(loaded)
  const large = fromDisk(conflict, { ...read, truncated: true })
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
  request: (command: string) => Promise<unknown>,
  check: (files: () => Files) => Promise<void>,
) {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  const previous = Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT")
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  const { createRoot } = await import("react-dom/client")
  const root = createRoot(document.createElement("div"))
  let files!: Files
  function Host() {
    files = useFiles(request as Parameters<typeof useFiles>[0], "room", true)
    return null
  }
  try {
    await act(async () => root.render(createElement(Host)))
    await act(async () => { await files.open(file.path) })
    await check(() => files)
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
      files().patch(file.path, (f) => fromDisk({ ...f, editor: draft.editor }, version("replacement").payload))
    })
    await act(async () => files().patch(file.path, (f) => resolveConflict(f, "keep")))
    await act(async () => { late.resolve(version("original")) })
    expect(files().current?.fileId).toBe("replacement")
    expect(files().current?.incoming).toBeUndefined()
    expect(contents(files().current!)).toBe("my edits")
  })
})

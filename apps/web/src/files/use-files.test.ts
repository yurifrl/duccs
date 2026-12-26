import { expect, test } from "bun:test"
import { EditorState } from "@codemirror/state"
import { changed, contents, fromDisk, relocate, resolveConflict, type BufferState } from "./use-files"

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

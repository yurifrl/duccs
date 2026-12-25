import { expect, test } from "bun:test"
import { EditorState } from "@codemirror/state"
import { changed, contents, fromDisk, relocate, type BufferState } from "./use-files"

const file: BufferState = { path: "/app/main.c", base: "original", truncated: false }
const draft = { ...file, editor: EditorState.create({ doc: "my edits" }) }

test("external edits update a clean buffer but never replace the current draft", () => {
  const read = { path: file.path, text: "from disk", truncated: false }
  expect(contents(fromDisk(file, read))).toBe("from disk")
  const conflict = fromDisk(draft, read)
  expect(conflict.incoming).toBe("from disk")
  expect(contents(conflict)).toBe("my edits")
  expect(changed(conflict)).toBe(true)
  expect(changed(fromDisk(conflict, { ...read, text: "my edits" }))).toBe(false)
  expect(fromDisk(conflict, { ...read, text: file.base }).incoming).toBeUndefined()
  expect(fromDisk(draft, { ...read, truncated: true }).error).toContain("draft")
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

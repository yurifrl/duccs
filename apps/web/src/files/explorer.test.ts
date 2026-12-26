import { expect, test } from "bun:test"
import type { ChannelWorkspace, WatchEntry } from "@duck/contracts"
import { type Directory, explorerRows } from "./explorer"

const project: ChannelWorkspace = {
  root: "/app", name: "app", kind: "dir", id: "project", roomId: "chat", grants: [], watches: [],
}
const loose: ChannelWorkspace = { ...project, kind: "file", id: "file", root: "/draft.zig", name: "draft.zig" }

function listing(path: string, folders: string[], files: string[]): Directory {
  const entries = [
    ...folders.map((path) => ({ path, kind: "dir" as const })),
    ...files.map((path) => ({ path, kind: "file" as const })),
  ]
  return { page: { path, total: entries.length, entries } }
}

test("browsing an attached folder or file needs no watches", () => {
  const disk = new Map([["/app", listing("/app", ["tests"], ["main.c"])]])
  const folders = [project, loose]
  const rows = explorerRows(folders, disk, new Set(), false, [])
  expect(rows.map(({ label, kind }) => [label, kind])).toEqual([
    ["app", "path"], ["tests", "path"], ["main.c", "content"], ["draft.zig", "content"],
  ])
  expect(explorerRows(folders, disk, new Set(), true, [])).toEqual([])
  expect(explorerRows(folders, disk, new Set(["/app"]), false, []).map((item) => item.path))
    .toEqual(["/app", "/draft.zig"])
})

test("Watching shows a nested exception once and follows files created under a watched folder", () => {
  const folder: ChannelWorkspace = { ...project, watches: [
    { path: "/app/tests", kind: "dir", enabled: true },
    { path: "/app/tests/output", kind: "dir", enabled: false },
    { path: "/app/tests/output/keep.rs", kind: "file", enabled: true },
    { path: "/app/tests/.hidden", kind: "file", enabled: true },
  ] }
  const disk = new Map([["/app/tests", listing("/app/tests", ["output"], ["sample.cpp"])]])
  const rows = () => explorerRows([folder, loose], disk, new Set(["/app/tests"]), true, [])
  expect(rows().map((item) => item.label)).toEqual(["app", "tests", "output", "keep.rs", "sample.cpp", ".hidden"])
  disk.set("/app/tests", listing("/app/tests", ["output"], ["new.cpp", "sample.cpp", ".hidden"]))
  expect(rows().map((item) => item.label)).toEqual(["app", "tests", "output", "keep.rs", "new.cpp", "sample.cpp", ".hidden"])
  expect(new Set(rows().map((item) => item.key)).size).toBe(rows().length)
  expect(rows().find((row) => row.label === "output")).toMatchObject({ excluded: true, open: true })
  disk.set("/app/tests", listing("/app/tests", [], ["sample.cpp"]))
  const missing: WatchEntry = {
    workspaceId: project.id, path: "/app/tests/output", folder: "/app/tests", kind: "folder",
    excluded: true, total: 0, files: [], missing: true,
  }
  const restored = explorerRows([folder], disk, new Set(["/app/tests"]), true, [missing])
  expect(restored.find((row) => row.label === "output")).toMatchObject({ excluded: true, missing: true })
  expect(restored.find((row) => row.label === "keep.rs")?.excluded).toBe(false)
})

test("a missing marked file can still be found to stop its watch", () => {
  const file: ChannelWorkspace = { ...loose, watches: [{ path: loose.root, kind: "file", enabled: true }] }
  const missing: WatchEntry = {
    workspaceId: file.id, path: file.root, folder: "/", kind: "file", total: 0, files: [], missing: true,
  }
  const rows = explorerRows([project, file], new Map(), new Set(), true, [missing])
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ path: file.root, kind: "file", missing: true, opens: false })
})

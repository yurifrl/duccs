import { expect, test } from "bun:test"
import { CODING_LIMITS, MAX_WATCH_READS, sha256Text } from "@duck/contracts"
import {
  captureProject, project, selectProject, uri, type BrowserInput, type ProjectReader, type ProjectSelection,
} from "./project"

const first: BrowserInput = {
  id: "first", language: "cpp", entry: "src/main.cpp",
  files: [{ path: "src/main.cpp", content: '#include "record.hpp"' }, { path: "src/record.hpp", content: "unsigned len;" }],
}

test("the mirror binds an inactive header to one workspace without reading, watching, or saving it", () => {
  const header = { path: "src/record.hpp", content: "unsigned short len;" }
  const overlay = project({ ...first, files: [first.files[0], header] })
  const other = project({ ...first, id: "second" })
  header.content = "later edit"
  expect(overlay.dependencies[0].content).toBe("unsigned short len;")
  expect(other.dependencies[0].content).toBe("unsigned len;")
  expect(project({ ...first, files: first.files.slice(0, 1) }).dependencies).toEqual([])
  expect(uri("source #1/test %.cpp")).toEqual("file:///workspace/source%20%231/test%20%25.cpp")
})

test("reject missing entries, unsafe paths, duplicate inputs and unapproved project flags", () => {
  const main = first.files[0]
  for (const path of [main.path, "/etc/passwd", "../secret", "src/../secret", "a//b", "./a", "a\\\\b", ".clangd", "compile_flags.txt"])
    expect(() => project({ ...first, files: [main, { path, content: "" }] })).toThrow()
  expect(() => project({ ...first, entry: "other/main.cpp" })).toThrow()
  expect(() => project({ ...first, files: [{ ...main, content: "😄".repeat(262_145) }] })).toThrow()
})

const paths = first.files.map(file => file.path)
const selection: ProjectSelection = {
  workspaceId: "a", entry: first.entry, paths, language: first.language,
  target: "wasm32-wasi", flags: ["-std=c++20"], providers: { clang: "1", clangd: "1" }, sysroot: "emscripten",
}
const header = "/a/src/record.hpp"

function editor(overrides: Partial<ProjectReader> = {}): ProjectReader {
  return {
    workspace: id => id === "a" || id === "b" ? { id, kind: "dir", root: "/" + id } : undefined,
    buffer: () => undefined,
    async browse() { throw new Error("Capture may not scan directories") },
    async readFile(path) {
      const file = first.files.find(source => source.path === path.slice(3))!
      return { path, text: file.content, fileId: path.slice(1).replaceAll("/", ":"), truncated: false }
    },
    ...overrides,
  }
}

test("capture overlays an inactive draft, normalizes LF and exposes only relative text to a worker", async () => {
  const tab = { text: "unsigned short len;\r\n", base: first.files[1].content, dirty: true, conflict: false, revision: 2, fileId: "a:src:record.hpp" }
  const reader = editor({ buffer: path => path === header ? tab : undefined })
  const input = await captureProject(reader, selection)
  const other = await captureProject(reader, { ...selection, workspaceId: "b" })
  tab.text = "later"
  const content = "unsigned short len;\n"
  expect(input.files[1]).toEqual({ path: paths[1], content })
  expect(input.sources[1]).toEqual({
    path: paths[1], fileId: tab.fileId, revision: await sha256Text(content), bufferVersion: 2,
  })
  expect(other.files[1]).toEqual(first.files[1])
  expect(input.id).not.toBe(other.id)
  expect(Object.isFrozen(input.files[1])).toBe(true)
  expect(Object.isFrozen(input.sources)).toBe(true)
  const worker = project(input).snapshot
  expect(Object.keys(worker).sort()).toEqual(["entry", "files", "id", "language"])
  expect(JSON.stringify(worker)).not.toContain("/a/")
})

test("an unwatched header change restarts every read once and updates the input ID", async () => {
  const files = editor()
  const before = await captureProject(files, selection)
  let headerReads = 0
  let mainReads = 0
  const reader = editor({
    async readFile(path) {
      const read = await files.readFile(path)
      if (path === header) {
        if (++headerReads >= 2) read.text = "short len;"
      } else mainReads++
      return read
    },
  })
  const result = await captureProject(reader, selection)
  expect(headerReads).toBe(4)
  expect(mainReads).toBe(4)
  expect(result.files[1].content).toBe("short len;")
  expect(result.id).not.toBe(before.id)
})

test("a repeated edit in an inactive tab leaves no mixed snapshot", async () => {
  const disk = editor()
  const tab = {
    fileId: "a:src:record.hpp", base: first.files[1].content, text: "draft",
    revision: 4, dirty: true, conflict: false,
  }
  const reader = editor({
    buffer: path => path === header ? tab : undefined,
    async readFile(path) {
      if (path === header) tab.revision++
      return disk.readFile(path)
    },
  })
  await expect(captureProject(reader, selection)).rejects.toThrow("inputs changed")
  expect(tab.revision).toBe(8)
  expect(tab.text).toBe("draft")
  tab.base = "stale"
  await expect(captureProject({ ...reader, readFile: disk.readFile }, selection)).rejects.toThrow("inputs changed")
})

test("ordering has no effect on identity, but each tool setting and the selected set do", async () => {
  const capture = (changes: Partial<ProjectSelection>) => captureProject(editor(), { ...selection, ...changes })
  const result = await capture({ paths: [...paths].reverse(), providers: { clangd: "1", clang: "1" } })
  expect(result.id).toBe((await capture({})).id)
  const variants = await Promise.all([
    capture({ paths: [first.entry] }), capture({ target: "other" }), capture({ flags: ["-std=c++17"] }),
    capture({ sysroot: "other" }), capture({ providers: { clang: "2", clangd: "1" } }),
  ])
  expect(new Set([result, ...variants].map(input => input.id)).size).toBe(variants.length + 1)
})

test("a loose file lists only itself and refuses a sibling before any read", async () => {
  let reads = 0
  const reader = editor({
    workspace: id => ({ id, kind: "file", root: header }),
    async readFile(path) {
      reads++
      return { path, text: "int x;", fileId: "1", truncated: false }
    },
  })
  const paths = await selectProject(reader, "a")
  expect(paths).toEqual(["record.hpp"])
  const single = { ...selection, entry: "record.hpp", paths }
  await expect(captureProject(reader, { ...single, paths: [...paths, "sibling.hpp"] }))
    .rejects.toThrow("Outside the linked file")
  expect(reads).toBe(0)
  expect((await captureProject(reader, single)).files).toEqual([{ path: "record.hpp", content: "int x;" }])
})

test("reject cross-room links, escaped paths, duplicate members and unverified disk identities", async () => {
  const reader = editor({ async readFile() { throw new Error("unexpected read") } })
  await expect(captureProject(reader, { ...selection, workspaceId: "foreign" })).rejects.toThrow("linked")
  await Promise.all(["../../etc", "/b/src/main.cpp", "src/../entry", first.entry].map(async path => {
    await expect(captureProject(reader, { ...selection, paths: [...paths, path] })).rejects.toThrow(/path/)
  }))
  const invalid = [
    { path: "/b/main", fileId: "1", truncated: false },
    { fileId: undefined, truncated: false },
    { fileId: "1", truncated: true },
  ]
  await Promise.all(invalid.map(async fields => {
    const files = editor({ readFile: async path => ({ path, text: "", ...fields }) })
    await expect(captureProject(files, selection)).rejects.toThrow(/identity|too large/)
  }))
})

test("detach during a read invalidates the capture, even on an immediate relink", async () => {
  const session = new AbortController()
  const reader = editor({ async readFile(path) {
    session.abort()
    return editor().readFile(path)
  } })
  await expect(captureProject(reader, selection, session.signal)).rejects.toMatchObject({ name: "AbortError" })
})

test("selection follows folder pages without a read and reports the first excluded file", async () => {
  let files = CODING_LIMITS.files as number
  const reader = editor({
    async browse(path, offset) {
      const entries = path === "/a"
        ? [{ path: "lib", kind: "dir" as const }]
        : Array.from({ length: files }, (_, i) => ({ path: i + ".h", kind: "file" as const }))
      return { path, entries: entries.slice(offset, offset + 100), total: entries.length }
    },
    async readFile() { throw new Error("Listing read a file") },
  })
  const list = await selectProject(reader, "a")
  expect(list.length).toBe(CODING_LIMITS.files)
  expect(list[0]).toBe("lib/0.h")
  files++
  await expect(selectProject(reader, "a")).rejects.toThrow("lib/512.h")
})

test("concurrent reads remain bounded and UTF-8 counts exactly at the project limit", async () => {
  let peak = 0
  let open = 0
  const megabyte = "😀".repeat(CODING_LIMITS.fileBytes / 4)
  const files = Array.from({ length: CODING_LIMITS.projectBytes / CODING_LIMITS.fileBytes }, (_, i) => i + ".h")
  const reader = editor({
    async readFile(path) {
      peak = Math.max(peak, ++open)
      await Promise.resolve()
      open--
      return { path, fileId: path.slice(3), text: path.endsWith(".h") ? megabyte : "a", truncated: false }
    },
  })
  const exact = { ...selection, entry: files[0], paths: files }
  expect((await captureProject(reader, exact)).bytes).toBe(CODING_LIMITS.projectBytes)
  expect(peak).toBeGreaterThan(1)
  expect(peak).toBeLessThanOrEqual(MAX_WATCH_READS)
  await expect(captureProject(reader, { ...exact, paths: [...files, "more"] })).rejects.toThrow("limit exceeded")
})

import { expect, test } from "bun:test"
import { operations, type Workspace, type WorkspaceChange, type WatchTree } from "@duck/contracts"
import { filesPanel } from "./files"

const room = { id: "a", name: "Learning", duckIds: ["d"], fanOutPerSave: 1 }
const root = "/project"
const file = `${root}/app.ts`

function explorer() {
  const active: Workspace = { id: "project", root, name: "Project", kind: "dir", channels: [
    { roomId: room.id, watches: [{ path: ".", kind: "dir", enabled: true }], grants: [] },
  ] }
  const folders: Workspace[] = [active,
    { ...active, id: "other", name: "Other chat", root: "/other", channels: [{ roomId: "b", watches: [], grants: [] }] },
    { ...active, id: "saved", name: "My notes", root: "/notes", channels: [] },
  ]
  const tree: WatchTree = { roomId: room.id, entries: [{ workspaceId: active.id, kind: "folder", path: root, folder: "/", total: 0, files: [] }] }
  const requests: string[] = []
  const changes: WorkspaceChange[] = []
  const opened: unknown[] = []
  const replacements: string[][] = []
  const controller = new AbortController()
  const replies = {
    async read(path: string) { return { path, text: "content\n\x1b]52;c;AAA\x07\u202e", truncated: true } },
    browse(path: string, offset: number) {
      return { path, total: 2, entries: [{ kind: "file", path: offset === 0 ? "app.ts" : "more.ts" }] }
    },
  }
  const panel = filesPanel({ async invoke(id, input, signal) {
    expect(signal).toBe(controller.signal)
    requests.push(id)
    switch (id) {
      case "workspace.list":
        expect(input).toEqual({ roomId: room.id })
        return { ok: true, payload: { folders } }
      case "watch.get":
        expect(input).toEqual({ roomId: room.id })
        return { ok: true, payload: tree }
      case "duck.list": return { ok: true, payload: { ducks: [{ id: "d", name: "Syntax" }, { id: "e", name: "Outsider" }] } }
      case "watch.set": {
        const { roomId, paths } = operations[id].input.parse(input)
        expect(roomId).toBe(room.id)
        replacements.push(paths)
        tree.entries = tree.entries.filter(entry => entry.workspaceId || paths.includes(entry.path))
        return { ok: true, payload: null }
      }
      case "workspace.change":
        changes.push(operations[id].input.parse(input))
        return { ok: true, payload: null }
      case "workspace.open":
        opened.push(operations[id].input.parse(input))
        return { ok: true, payload: active }
      case "workspace.browse": {
        const params = operations[id].input.parse(input)
        expect(params.roomId).toBe(room.id)
        return { ok: true, payload: replies.browse(params.path, params.offset ?? 0) }
      }
      case "file.read": {
        const params = operations[id].input.parse(input)
        expect(params.roomId).toBe(room.id)
        return { ok: true, payload: await replies.read(params.path) }
      }
      default: throw new Error(`Unexpected file operation ${id}`)
    }
  } }, room)
  function index(text: string) {
    const i = panel.rows().findIndex(row => row.text.includes(text))
    if (i < 0) throw new Error(`Missing row ${text}`)
    return i
  }
  return {
    active, tree, requests, changes, opened, replacements, replies, controller,
    load: () => panel.load(controller.signal), paths: () => panel.paths!(),
    text: () => panel.rows().map(row => row.text).join("\n"),
    select: async (text: string) => panel.rows()[index(text)].select!(),
    edit: async (text: string, value: string) => panel.rows()[index(text)].edit!.submit(value),
    key: async (text: string, key: string) => panel.key!(key, index(text)),
  }
}

test("only linked paths are browsed, one page at a time, and inspection never writes or watches", async () => {
  const ui = explorer()
  await ui.load()
  expect(ui.text()).not.toContain("Other chat")
  expect(ui.requests.sort()).toEqual(["duck.list", "watch.get", "workspace.list"])
  await ui.select("Project ·")
  expect(ui.paths()).toEqual([file])
  expect(ui.text()).toContain("[x] ▸ app.ts")
  await ui.select("Load more")
  expect(ui.paths()).toEqual([file, `${root}/more.ts`])
  expect(ui.requests).not.toContain("file.read")
  await ui.select("app.ts")
  expect(ui.text()).toContain("content")
  expect(ui.text()).toContain("Preview truncated")
  expect(ui.text()).not.toMatch(/[\x1b\x07\u202e]/)
  await ui.select("app.ts")
  expect(ui.text()).not.toContain("content")
  expect(ui.changes).toEqual([])
})

test("watch toggles honor inherited marks, quiet mode and explicit exclusions", async () => {
  const ui = explorer()
  await ui.load()
  await ui.select("Project ·")
  await ui.key("app.ts", "m")
  await ui.key("app.ts", "space")
  const base = { kind: "watch", id: "project", roomId: room.id, path: file } as const
  expect(ui.changes).toEqual([{ ...base, enabled: true, quiet: true }, { ...base, enabled: false }])
  ui.active.channels[0].watches.push({ path: "app.ts", kind: "file", enabled: false })
  ui.tree.entries.push({ workspaceId: "project", path: file, kind: "file", folder: root, excluded: true, total: 0, files: [] })
  await ui.load()
  await ui.select("Watching")
  await ui.select("Excluded")
  expect(ui.changes.at(-1)).toEqual({ ...base, enabled: null })
})

test("legacy removal preserves paused and newly added rules and excludes workspace watches", async () => {
  const ui = explorer()
  const legacy = (path: string, paused = false) => ({
    path, kind: "file" as const, folder: "/", paused, total: 1, files: [{ path }],
  })
  ui.tree.entries.push(legacy("/a"), legacy("/b", true))
  await ui.load()
  await ui.select("Watching")
  expect(ui.text()).toContain("/b · paused")
  expect(ui.paths()).toEqual(["/a"])
  await ui.edit("Remove legacy watch · /a", "")
  expect(ui.replacements).toHaveLength(0)
  ui.tree.entries.push(legacy("/new"))
  await ui.edit("Remove legacy watch · /a", "remove")
  expect(ui.replacements).toEqual([["/b", "/new"]])
  expect(ui.paths()).toEqual(["/new"])
  await ui.edit("Remove legacy watch · /b", "remove")
  expect(ui.replacements.at(-1)).toEqual(["/new"])
  expect(ui.changes).toHaveLength(0)
})

test("replacing a folder's child rules requires an explicit confirmation", async () => {
  const ui = explorer()
  ui.active.channels[0].watches.push({ path: "app.ts", kind: "file", enabled: false })
  await ui.load()
  await ui.key("Project ·", "space")
  await ui.select("Cancel")
  await ui.key("Project ·", "space")
  expect(ui.changes).toEqual([])
  await ui.select("Stop watching all")
  expect(ui.changes).toEqual([{ kind: "watch", id: "project", roomId: room.id, path: root, enabled: false }])
})

test("attached files and watch paths are scoped to this chat and dropped after unlink", async () => {
  const ui = explorer()
  ui.active.kind = "file"
  ui.active.channels[0].watches = []
  ui.tree.entries = [{ workspaceId: "other", kind: "file", path: "/other/key", folder: "/other", total: 1, files: [{ path: "/other/key" }] }]
  await ui.load()
  expect(ui.paths()).toEqual([root])
  await ui.select("Project ·")
  expect(ui.text()).toContain("content")
  await ui.select("Manage Project")
  await ui.select("Remove from chat")
  ui.active.channels = []
  await ui.select("Confirm removal")
  expect(ui.paths()).toEqual([])
  expect(ui.text()).not.toContain("content")
  expect(ui.text()).not.toContain("/other")
})

test("add, link, rename and confirmed removal send only metadata commands", async () => {
  const ui = explorer()
  await ui.load()
  await ui.edit("Add workspace", "/new")
  await ui.edit("Add file", "/new.txt")
  expect(ui.opened).toEqual([{ roomId: room.id, path: "/new", kind: "dir" }, { roomId: room.id, path: "/new.txt", kind: "file" }])
  await ui.select("Saved workspaces")
  await ui.select("My notes · /notes")
  await ui.select("Manage Project")
  await ui.edit("Rename label", "  New label  ")
  await ui.select("Remove from chat")
  await ui.select("Cancel removal")
  expect(ui.changes).toHaveLength(2)
  await ui.select("Remove from chat")
  await ui.select("Confirm removal")
  expect(ui.changes).toEqual([
    { kind: "link", roomId: room.id, id: "saved", attached: true },
    { kind: "rename", id: "project", name: "New label" },
    { kind: "link", roomId: room.id, id: "project", attached: false },
  ])
})

test("only members can receive grants and the draft stays local until Save", async () => {
  const ui = explorer()
  await ui.load()
  await ui.select("Manage Project")
  expect(ui.text()).not.toContain("Outsider")
  await ui.select("Syntax")
  await ui.select("read & write")
  await ui.select("Cancel access")
  await ui.select("Syntax")
  await ui.select("( ) read")
  await ui.select("Include in context")
  expect(ui.changes).toEqual([])
  await ui.select("Save access")
  expect(ui.changes).toEqual([{ kind: "grant", roomId: room.id, id: "project",
    grant: { duckId: "d", access: "read", context: true, wake: false } }])
})

test("a mismatched response or expired request cannot populate the file preview", async () => {
  const ui = explorer()
  await ui.load()
  ui.replies.browse = path => ({ path, entries: [{ path: "../escape", kind: "file" }], total: 1 })
  await expect(ui.select("Project ·")).rejects.toThrow()
  expect(ui.paths()).toEqual([])
  ui.replies.browse = path => ({ path, entries: [{ path: "app.ts", kind: "file" }], total: 1 })
  await ui.select("Project ·")
  ui.replies.read = async () => ({ path: "/other", text: "private", truncated: false })
  await expect(ui.select("app.ts")).rejects.toThrow()
  ui.replies.read = async path => {
    ui.controller.abort()
    return { path, text: "private", truncated: false }
  }
  await expect(ui.select("app.ts")).rejects.toThrow()
  expect(ui.text()).not.toContain("private")
  expect(ui.changes).toEqual([])
})

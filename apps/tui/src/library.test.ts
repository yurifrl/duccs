import { expect, test } from "bun:test"
import { libraryPath, operations, type LibraryFile } from "@duck/contracts"
import { filesPanel } from "./files"
import { libraryPanel } from "./library"
import type { Client } from "./request"

const room = { id: "room", name: "Review", duckIds: [], fanOutPerSave: 1 }
const note: LibraryFile = { id: crypto.randomUUID(), name: "notes.md", roomIds: [room.id], version: 2 }
const other: LibraryFile = { ...note, id: crypto.randomUUID(), roomIds: ["elsewhere"], version: 8 }

async function session() {
  const log: { name: string; input: unknown }[] = []
  const controller = new AbortController()
  const files = [note, other]
  const server = {
    conflict: false,
    read: () => ({ ...note, text: "Hello\n\x1b]52;c;AAA\x07\u202e\n" + "x\n".repeat(220) }),
  }
  const client: Client = { async invoke(name, input, signal) {
    log.push({ name, input })
    expect(signal).toBe(controller.signal)
    if (name === "workspace.list") return { ok: true, payload: { folders: [] } }
    if (name === "watch.get") return { ok: true, payload: { roomId: room.id, entries: [] } }
    if (name === "duck.list") return { ok: true, payload: { ducks: [] } }
    if (name === "library.list") return { ok: true, payload: { files } }
    if (name === "library.read") return { ok: true, payload: server.read() }
    if (name === "library.link") {
      if (server.conflict) return { ok: false, error: { code: "conflict", message: "private detail" } }
      const { id, roomId, expectedVersion, attached } = operations[name].input.parse(input)
      const index = files.findIndex(file => file.id === id)
      const file = files[index]
      const roomIds = attached ? [...file.roomIds, roomId] : file.roomIds.filter(id => id !== roomId)
      return { ok: true, payload: files[index] = { ...file, roomIds, version: expectedVersion + 1 } }
    }
    throw new Error(`Unexpected operation ${name}`)
  } }
  const panel = libraryPanel(client, room.id)
  const explorer = filesPanel(client, room, panel)
  await explorer.load(controller.signal)
  const rows = () => panel.rows().map(item => item.text).join("\n")
  const row = (label: string) => panel.rows().find(item => item.text.includes(label))!
  const inputs = (operation: string) => log.filter(entry => entry.name === operation).map(entry => entry.input)
  return { controller, server, panel, rows, row, inputs, paths: () => explorer.paths!() }
}

test("listing is metadata-only and only an attached file can be read or mentioned", async () => {
  const { rows, row, inputs, paths } = await session()
  expect(paths()).toEqual([libraryPath(note)])
  expect(inputs("library.list")).toEqual([{}])
  expect(inputs("library.read")).toHaveLength(0)
  expect(rows()).not.toContain("elsewhere")
  expect(row("notes.md · v8").select).toBeUndefined()
  await row("notes.md · v2").select!()
  expect(inputs("library.read")).toEqual([{ roomId: room.id, id: note.id }])
  expect(rows()).toContain("Hello")
  expect(rows()).toContain("Preview truncated")
  expect(rows()).not.toMatch(/[\x1b\x07\u202e]/)
  await row("notes.md · v2").select!()
  expect(rows()).not.toContain("Hello")
  expect(inputs("library.read")).toHaveLength(1)
})

test("link and unlink require explicit intent and use stable IDs despite duplicate names", async () => {
  const { row, inputs, paths, rows } = await session()
  await row("Link to this").edit!.submit("wrong")
  expect(inputs("library.link")).toHaveLength(0)
  await row("Link to this").edit!.submit("link")
  expect(paths()).toEqual([libraryPath(note), libraryPath(other)])
  await row("notes.md · v2").select!()
  await row("Unlink").edit!.submit("unlink")
  expect(rows()).not.toContain("Hello")
  expect(paths()).toEqual([libraryPath(other)])
  expect(inputs("library.link")).toEqual([
    { roomId: room.id, id: other.id, expectedVersion: 8, attached: true },
    { roomId: room.id, id: note.id, expectedVersion: 2, attached: false },
  ])
})

test("failed and mismatched replies never expose unrelated file text or server errors", async () => {
  const { server, panel, row, controller, rows, paths } = await session()
  server.conflict = true
  await row("Link to this").edit!.submit("link")
  expect(panel.hints()).toContain("unconfirmed")
  expect(panel.hints()).not.toContain("private")
  expect(paths()).toEqual([libraryPath(note)])
  for (const response of [other, { ...note, roomIds: [] }, { ...note, version: 1 }]) {
    server.read = () => ({ ...response, text: "private text" })
    await expect(row("notes.md · v2").select!()).rejects.toThrow()
  }
  server.read = () => {
    controller.abort()
    return { ...note, text: "private text" }
  }
  await expect(row("notes.md · v2").select!()).rejects.toThrow()
  expect(rows()).not.toContain("private text")
})

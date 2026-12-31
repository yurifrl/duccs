import { expect, test } from "bun:test"
import type { MessagePart, SaveEntry, SaveTarget, Surface, SurfacePort } from "@duck/contracts"
import { openDocumentStore } from "../storage/documents"
import { scriptedEngine } from "../testing"
import { openRoomLog, segmentDocumentId } from "./log"
import type { RoomStore } from "./rooms"
import { openSave } from "./save"

const target = "memory"
const page: Surface = {
  id: "report", title: "Report", renderer: "markdown", placement: "tab", ownerDuckId: "notes",
  roomId: "garden", sourceHash: "content", version: 2,
}
const exportPage = { target, kind: "surface", roomId: page.roomId, id: page.id, version: page.version } as const

function fixture(read: SurfacePort["read"] = async () => undefined) {
  const documents = openDocumentStore({ engine: scriptedEngine() })
  const log = openRoomLog({ documents })
  const saved: SaveEntry[] = []
  const memory: SaveTarget = {
    id: target, name: "In memory",
    async save(entry) { saved.push(entry); return { path: "memory:note" } },
  }
  const rooms = {
    async get(id: string) {
      if (id !== "garden" && id !== "other") return undefined
      return { id, name: id, duckIds: [], fanOutPerSave: 1 }
    },
  } satisfies Pick<RoomStore, "get">
  const save = openSave({ [target]: memory }, rooms, documents, { read }, log)
  return { save, saved, log, documents }
}

test("scoped exports resolve only current room messages and omit nested tool output without rewriting the log", async () => {
  const { save, log, saved } = fixture()
  const tool = { type: "tool-read", state: "done", output: "private result" } as const
  const parts: MessagePart[] = [
    { type: "text", text: "Garden plan" }, tool,
    { type: "data-hidden", data: { title: "Steps", wraps: [tool] } },
  ]
  const { id, roomId } = await log.append({ roomId: "garden", author: "notes", parts })
  const request = { target, kind: "message", id, roomId } as const
  await expect(save.run({ ...request, roomId: "other" })).rejects.toThrow()
  await expect(save.run({ ...request, version: 1 })).rejects.toThrow()
  expect(saved).toHaveLength(0)
  await save.run(request)
  const status = { type: tool.type, state: tool.state }
  expect(saved).toEqual([{
    kind: "message", room: roomId, title: "Garden plan",
    parts: [parts[0], status, { type: "data-hidden", data: { title: "Steps", wraps: [status] } }],
  }])
  expect((await log.messages(roomId))[0].parts).toEqual(parts)
  await save.run({ target, kind: "message", id })
  expect(saved[1]).toMatchObject({ parts })
})

test("cleared or unindexed messages and unknown destinations never reach a target", async () => {
  const { save, log, saved, documents } = fixture()
  const message = await log.append({ roomId: "garden", author: "notes", parts: [{ type: "text", text: "Old" }] })
  const { roomId, id } = message
  const request = { target, roomId, id, kind: "message" } as const
  expect(save.targets()).toEqual([{ id: target, name: "In memory" }])
  await expect(save.run({ ...request, target: "constructor" })).rejects.toThrow("Unknown save target")
  await expect(save.run({ ...request, target: "missing" })).rejects.toThrow("Unknown save target")
  await log.clear(roomId)
  await expect(save.run(request)).rejects.toThrow("Message unavailable")
  await documents.write([{
    kind: "room-log-segment", id: segmentDocumentId(roomId, 3), body: { roomId, index: 3, messages: [message] },
  }])
  await expect(save.run(request)).rejects.toThrow("Message unavailable")
  expect(saved).toHaveLength(0)
})

test("an export uses the exact published version, while a legacy unscoped export can request the latest", async () => {
  const reads: unknown[] = []
  const { save, saved } = fixture(async (id, version) => {
    reads.push([id, version])
    return { surface: { ...page, version: version ?? 5 }, source: `Edition ${version ?? 5}` }
  })
  await save.run(exportPage)
  await save.run({ target, kind: "surface", id: page.id })
  expect(reads).toEqual([[page.id, 2], [page.id, undefined]])
  expect(saved).toEqual([2, 5].map(version => ({
    kind: "surface", title: page.title, room: page.roomId, surface: { ...page, version },
    body: new TextEncoder().encode(`Edition ${version}`),
  })))
})

test("missing, draft, mismatched and foreign pages cannot be exported, nor can a page without a version", async () => {
  const invalid = [
    undefined, { ...page, roomId: "other" }, { ...page, id: "different" }, { ...page, version: 9 },
    { ...page, draft: { sourceHash: "pending", at: 1 } },
  ]
  await Promise.all(invalid.map(async surface => {
    const { save, saved } = fixture(async () => surface && { surface, source: "private" })
    await expect(save.run(exportPage)).rejects.toThrow()
    expect(saved).toHaveLength(0)
  }))
  const { save, saved } = fixture(async () => ({ surface: page, source: "latest" }))
  await expect(save.run({ ...exportPage, version: undefined })).rejects.toThrow()
  expect(saved).toHaveLength(0)
})

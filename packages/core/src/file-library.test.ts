import { describe, expect, test } from "bun:test"

import { MAX_EDIT_FILE_BYTES, libraryPath, libraryWorkspace, type LibraryFile } from "@duck/contracts"

import { openFileLibrary } from "./file-library"
import { openRoomStore } from "./rooms/rooms"
import { openDocumentStore } from "./storage/documents"
import { scriptedEngine } from "./testing"

async function fixture() {
  const engine = scriptedEngine()
  const documents = openDocumentStore({ engine })
  const library = openFileLibrary(documents)
  const rooms = openRoomStore({ documents })
  const [left, right] = await Promise.all([rooms.create({ name: "left" }), rooms.create({ name: "right" })])
  const create = (name: string) => library.create({ roomId: left.id, name })
  return { documents, library, engine, roomId: left.id, other: right.id, create }
}

const edit = (file: LibraryFile, roomId: string) => ({ id: file.id, roomId, expectedVersion: file.version })

describe("database files", () => {
  test("autosaves publish metadata alone and two writers cannot silently overwrite each other", async () => {
    const { create, documents, library, roomId } = await fixture()
    const file = await create("code.c")
    const changes: string[][] = []
    documents.subscribe((docs) => changes.push(docs.map(({ kind }) => kind)))
    const write = (text: string) => library.write({ ...edit(file, roomId), text })
    const [first, second] = await Promise.allSettled([write("first"), write("second")])
    expect(first).toMatchObject({ status: "fulfilled", value: { version: 2 } })
    expect(second).toMatchObject({ status: "rejected", reason: { code: "stale" } })
    const current = await library.read({ id: file.id, roomId })
    expect(current).toEqual({ ...file, version: 2, text: "first" })
    await library.write({ ...edit(current, roomId), text: "first" })
    expect(changes).toEqual([["library-file", "library-content"]])
    expect(await library.list()).toEqual([{ ...file, version: current.version }])
    expect(await documents.list("room-log-index")).toEqual([])
    expect(await documents.list("room-watch")).toEqual([])
    await expect(library.remove({ id: file.id, expectedVersion: file.version })).rejects.toMatchObject({ code: "stale" })
    await library.remove({ id: file.id, expectedVersion: current.version })
    expect(await library.list()).toEqual([])
    expect(await documents.list("library-content")).toEqual([])
  })

  test("UTF-8 validation and the byte ceiling match disk writes", async () => {
    const { create, library, roomId } = await fixture()
    const file = await create("main.c")
    for (const text of ["\0", "\ud800", "é".repeat(MAX_EDIT_FILE_BYTES / 2 + 1)]) {
      await expect(library.write({ ...edit(file, roomId), text })).rejects.toMatchObject({ code: "refused" })
    }
    expect(await library.read({ id: file.id, roomId })).toEqual({ ...file, text: "" })
  })

  test("only an exact, live file mention in a linked channel resolves text", async () => {
    const { create, library, roomId, other } = await fixture()
    const file = await create("main.c")
    const path = libraryPath(file)
    const edited = await library.write({ ...edit(file, roomId), text: "private text" })
    const pinned = await library.validateMention(roomId, path)
    expect(pinned).toBe(edited.version)
    expect(await library.mention(roomId, path, pinned)).toEqual({ path, content: "private text" })
    await expect(library.mention(roomId, path, file.version)).rejects.toMatchObject({ code: "stale" })
    for (const target of [path, "/tmp/main.c", path + ".txt", path + "/../other.c"]) {
      const room = target === path ? other : roomId
      await expect(library.validateMention(room, target)).rejects.toMatchObject({ code: "forbidden" })
      await expect(library.mention(room, target)).rejects.toMatchObject({ code: "forbidden" })
    }
    await expect(library.read({ id: file.id, roomId: other })).rejects.toMatchObject({ code: "forbidden" })
    await expect(library.write({ ...edit(edited, other), text: "x" })).rejects.toMatchObject({ code: "forbidden" })
    await library.link({ ...edit(edited, roomId), attached: false })
    await expect(library.mention(roomId, path)).rejects.toMatchObject({ code: "forbidden" })
  })

  test("an editor binding identifies only this file, survives autosave and expires on a rapid relink", async () => {
    const { create, library, roomId, other } = await fixture()
    const file = await create("main.c")
    const workspace = libraryWorkspace(file, roomId)
    const lifetime = new AbortController()
    await expect(library.bind(other, workspace.id, lifetime.signal)).rejects.toMatchObject({ code: "forbidden" })
    const link = await library.bind(roomId, workspace.id, lifetime.signal)
    const edited = await library.write({ ...edit(file, roomId), text: "new" })
    expect(await link.identify(file.name)).toEqual({ absolute: libraryPath(file), fileId: workspace.id })
    await expect(link.identify("../main.c")).rejects.toMatchObject({ code: "stale" })
    const removed = await library.link({ ...edit(edited, roomId), attached: false })
    const attached = await library.link({ ...edit(removed, roomId), attached: true })
    expect(link.signal.aborted).toBe(true)
    await expect(link.verify()).rejects.toMatchObject({ code: "stale" })
    const active = await library.bind(roomId, workspace.id, lifetime.signal)
    await library.remove({ id: attached.id, expectedVersion: attached.version })
    expect(active.signal.aborted).toBe(true)
  })

  test("channel deletion keeps files and only retires explicitly selected, unchanged, unshared files", async () => {
    const { documents, create, library, roomId, other } = await fixture()
    const [keep, drop, modified, copy] = await Promise.all(["a", "b", "c", "d"].map(create))
    const [shared] = await Promise.all([
      library.link({ ...edit(copy, other), attached: true }),
      library.write({ ...edit(modified, roomId), text: "latest" }),
    ])
    const unrelated = await library.create({ roomId: other, name: "d" })
    const seen: string[][] = []
    documents.subscribe((_changes, retires) => seen.push(retires.map(({ id }) => id)))
    await library.deleteRoom(roomId, [], [drop, modified, shared, unrelated])
    expect(seen).toHaveLength(1)
    expect(seen[0]?.sort()).toEqual([roomId, drop.id, drop.id].sort())
    const files = await library.list()
    expect(files.map((f) => f.id).sort()).toEqual([keep.id, modified.id, copy.id, unrelated.id].sort())
    expect(files.find((f) => f.id === keep.id)?.roomIds).toEqual([])
    expect(files.find((f) => f.id === copy.id)?.roomIds).toEqual([other])
    expect(files.find((f) => f.id === unrelated.id)).toEqual(unrelated)
    expect(await documents.read("library-content", drop.id)).toBeUndefined()
    const retained = files.find((f) => f.id === modified.id)!
    await expect(library.link({ ...edit(retained, roomId), attached: true })).rejects.toMatchObject({ code: "invalid" })
    await library.link({ ...edit(retained, other), attached: true })
    expect(await library.read({ roomId: other, id: retained.id })).toMatchObject({ text: "latest" })
  })

  test("a new file racing channel deletion cannot keep a dangling channel link", async () => {
    const { documents, create, library, roomId } = await fixture()
    const scan = documents.list
    let created: LibraryFile | undefined
    documents.list = async (kind) => {
      const result = await scan(kind)
      if (kind === "library-file" && !created) created = await create("late.c")
      return result
    }
    await library.deleteRoom(roomId, [])
    expect(await library.list()).toMatchObject([{ id: created!.id, roomIds: [] }])
    await expect(create("too late.c")).rejects.toMatchObject({ code: "invalid" })
  })

  test("failed and shared transfers keep the draft and a successful move blocks stale autosaves only on its file", async () => {
    const { create, library, roomId, other } = await fixture()
    const [draft, second] = await Promise.all([create("one"), create("two")])
    const shared = await library.link({ ...edit(draft, other), attached: true })
    const path = "/workspace/one"
    const refusal = async () => { throw new Error("publish failed") }
    await expect(library.saveAs({ ...edit(shared, roomId), path }, refusal)).rejects.toMatchObject({ code: "conflict" })
    const file = await library.link({ ...edit(shared, other), attached: false })
    const save = { ...edit(file, roomId), path }
    await expect(library.saveAs(save, refusal)).rejects.toThrow("publish failed")
    expect(await library.read(save)).toMatchObject(file)
    const published = Promise.withResolvers<void>()
    const move = library.saveAs(save, async () => {
      await published.promise
      return { path, bytes: 0 }
    })
    const late = library.write({ ...edit(file, roomId), text: "late" })
    const changed = await library.write({ ...edit(second, roomId), text: "independent" })
    published.resolve()
    await move
    await expect(late).rejects.toMatchObject({ code: "stale" })
    expect(await library.list()).toEqual([changed])
  })
})

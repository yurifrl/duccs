import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { MAX_PICTURE_BYTES, UNPOSTED_PICTURE_TTL_MS } from "@duck/contracts"

import { pictureBytes, quietLogger, tempProject, type TempProject, waitFor } from "../testing"
import { absentPictureStore, openPictureStore } from "./pictures"

const ROOM = "room_1"
const UNKNOWN = "pic_00000000-0000-4000-8000-000000000000.png"

const folders: TempProject[] = []
afterEach(() => { for (const folder of folders.splice(0)) folder.done() })

function open() {
  const folder = tempProject()
  folders.push(folder)
  const dir = join(folder.root, "pictures")
  return {
    dir,
    store: openPictureStore({ dir, log: quietLogger() }),
    posted: (id: string, roomId = ROOM) => existsSync(join(dir, roomId, id)),
    unposted: (id: string, roomId = ROOM) => existsSync(join(dir, roomId, "unposted", id)),
    /** Makes a file as old as an expired upload. */
    age(...path: string[]) {
      const at = (Date.now() - UNPOSTED_PICTURE_TTL_MS - 60_000) / 1000
      utimesSync(join(dir, ...path), at, at)
    },
  }
}

const ref = (id: string, name = "shot.png") => ({ kind: "picture" as const, id, name })

describe("the picture store", () => {
  test("takes the four types by their bytes, and a file's name says which it is", async () => {
    const { store, unposted } = open()
    for (const [bytes, extension, mediaType] of [
      [pictureBytes(), "png", "image/png"],
      [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]), "jpg", "image/jpeg"],
      [Buffer.from("GIF87a."), "gif", "image/gif"],
      [Buffer.from("GIF89a."), "gif", "image/gif"],
      [Buffer.from("RIFF\x01\x02\x03\x04WEBPVP8 "), "webp", "image/webp"],
    ] as const) {
      const added = await store.add(ROOM, bytes)
      expect(added).toEqual({ id: expect.stringMatching(new RegExp(`^pic_.+\\.${extension}$`)), mediaType })
      expect(unposted(added.id)).toBe(true)
    }
  })

  test("refuses what is not a picture, and one that is too large", async () => {
    const { store, dir } = open()
    for (const bytes of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "plain text", "RIFF1234WAVE", ""]) {
      await expect(store.add(ROOM, Buffer.from(bytes))).rejects.toMatchObject({ code: "invalid" })
    }
    await expect(store.add(ROOM, pictureBytes(MAX_PICTURE_BYTES + 1))).rejects.toMatchObject({ code: "too_large" })
    expect(existsSync(dir)).toBe(false)
  })

  test("a posted picture comes back byte for byte, and only once it is posted", async () => {
    const { store, posted, unposted } = open()
    const bytes = pictureBytes(70_000)
    const { id } = await store.add(ROOM, bytes)
    await expect(store.read(ROOM, id)).rejects.toMatchObject({ code: "missing" })

    expect(await store.pin(ROOM, [ref(id)])).toEqual([{ ...ref(id), mediaType: "image/png" }])

    expect([posted(id), unposted(id)]).toEqual([true, false])
    const read = await store.read(ROOM, id)
    expect(read.mediaType).toBe("image/png")
    expect(Buffer.from(read.bytes).equals(bytes)).toBe(true)
  })

  test("pinning again changes nothing, and a picture named twice is pinned once", async () => {
    const { store } = open()
    const { id } = await store.add(ROOM, pictureBytes())
    const first = await store.pin(ROOM, [ref(id, "a.png"), ref(id, "b.png")])
    expect(first.map(({ name }) => name)).toEqual(["a.png", "b.png"])
    expect(await store.pin(ROOM, [ref(id, "a.png"), ref(id, "b.png")])).toEqual(first)
  })

  test("another room's picture is not there to pin or read", async () => {
    const { store, unposted } = open()
    const [waiting, held] = await Promise.all([store.add(ROOM, pictureBytes()), store.add(ROOM, pictureBytes())])
    await store.pin(ROOM, [ref(held.id)])
    await expect(store.pin("room_2", [ref(waiting.id)])).rejects.toMatchObject({ code: "stale" })
    await expect(store.pin("room_2", [ref(held.id)])).rejects.toMatchObject({ code: "stale" })
    await expect(store.read("room_2", held.id)).rejects.toMatchObject({ code: "missing" })
    expect(unposted(waiting.id)).toBe(true)
  })

  test("an id that is not one of ours never becomes a path", async () => {
    const { store, dir } = open()
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "secret.png"), "secret")
    for (const id of ["../secret.png", "unposted", "pic_1.png", `${UNKNOWN}/..`, UNKNOWN.replace("png", "svg")]) {
      await expect(store.read(ROOM, id)).rejects.toMatchObject({ code: "invalid" })
      await expect(store.pin(ROOM, [ref(id)])).rejects.toMatchObject({ code: "invalid" })
      await expect(store.remove(ROOM, [id])).rejects.toMatchObject({ code: "invalid" })
    }
    for (const roomId of ["..", ".", "", "a/b", "a\\b", "room 1"]) {
      await expect(store.add(roomId, pictureBytes())).rejects.toMatchObject({ code: "invalid" })
      await expect(store.read(roomId, UNKNOWN)).rejects.toMatchObject({ code: "invalid" })
      await expect(store.removeRoom(roomId)).rejects.toMatchObject({ code: "invalid" })
    }
    expect(readdirSync(dir)).toEqual(["secret.png"])
  })

  test("a message over the total, or naming a picture that is gone, moves nothing", async () => {
    const { store, unposted } = open()
    const added = await Promise.all([1, 2, 3].map(() => store.add(ROOM, pictureBytes(MAX_PICTURE_BYTES))))
    await expect(store.pin(ROOM, added.map(({ id }) => ref(id)))).rejects.toMatchObject({ code: "too_large" })
    await expect(store.pin(ROOM, [ref(added[0]!.id), ref(UNKNOWN)])).rejects.toMatchObject({
      code: "stale", message: "Attach this picture again.",
    })
    expect(added.every(({ id }) => unposted(id))).toBe(true)
  })

  test("only old uploads expire: in every room on prune, in its own room on add", async () => {
    const { store, posted, unposted, age } = open()
    const [old, young, held, other] = await Promise.all([
      store.add(ROOM, pictureBytes()), store.add(ROOM, pictureBytes()),
      store.add(ROOM, pictureBytes()), store.add("room_2", pictureBytes()),
    ])
    await store.pin(ROOM, [ref(held.id)])
    age(ROOM, "unposted", old.id)
    age(ROOM, held.id)
    age("room_2", "unposted", other.id)

    await store.add(ROOM, pictureBytes())
    await waitFor(() => !unposted(old.id), "the room's expired upload to go")
    expect(unposted(other.id, "room_2")).toBe(true)

    await store.prune()
    expect(unposted(other.id, "room_2")).toBe(false)
    expect(unposted(young.id)).toBe(true)
    expect(posted(held.id)).toBe(true)
    await expect(store.pin(ROOM, [ref(old.id)])).rejects.toMatchObject({ code: "stale" })
  })

  test("removes the pictures named, or a whole room, and nothing of another room", async () => {
    const { store, dir, posted } = open()
    const [one, two, other] = await Promise.all([
      store.add(ROOM, pictureBytes()), store.add(ROOM, pictureBytes()), store.add("room_2", pictureBytes()),
    ])
    await Promise.all([store.pin(ROOM, [ref(one.id), ref(two.id)]), store.pin("room_2", [ref(other.id)])])

    await store.remove(ROOM, [one.id, UNKNOWN])
    expect([posted(one.id), posted(two.id)]).toEqual([false, true])

    await store.removeRoom(ROOM)
    await store.removeRoom("room_never_had_one")
    expect(readdirSync(dir)).toEqual(["room_2"])
    expect(posted(other.id, "room_2")).toBe(true)
  })

  test("with no folder to keep them, pictures are unavailable and removing them does nothing", async () => {
    const store = absentPictureStore()
    expect(store.available).toBe(false)
    for (const call of [store.add(ROOM, pictureBytes()), store.pin(ROOM, [ref(UNKNOWN)]), store.read(ROOM, UNKNOWN)]) {
      await expect(call).rejects.toMatchObject({ code: "unavailable" })
    }
    await Promise.all([store.remove(ROOM, [UNKNOWN]), store.removeRoom(ROOM), store.prune()])
  })
})

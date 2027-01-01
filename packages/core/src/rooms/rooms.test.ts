import { describe, expect, spyOn, test } from "bun:test"

import { CHAT_MARK } from "@duck/contracts"

import { openDocumentStore } from "../storage/documents"
import { scriptedEngine } from "../testing"
import { openRoomStore } from "./rooms"

const AT = 1_700_000_000_000

function roomStore() {
  return openRoomStore({ documents: openDocumentStore({ engine: scriptedEngine() }), now: () => AT })
}

describe("direct messages", () => {
  test("twenty opens at once for one duck make one room, and another duck gets its own", async () => {
    const rooms = roomStore()
    // A channel holding the same duck is not its direct message.
    const channel = await rooms.create({ name: "hall", duckIds: ["one"] })

    const opened = await Promise.all(Array.from({ length: 20 }, () => rooms.openDirect({ duckId: "one", name: "One" })))
    const other = await rooms.openDirect({ duckId: "two", name: "Two" })

    expect(new Set(opened.map((room) => room.id)).size).toBe(1)
    expect(opened[0]).toMatchObject({ kind: "direct", name: "One", duckIds: ["one"] })
    expect(other.id).not.toBe(opened[0]!.id)
    expect(await rooms.list()).toHaveLength(3)
    expect(await rooms.channels()).toEqual([channel])
  })

  test("settings and members are refused, and the room is left as it was", async () => {
    const rooms = roomStore()
    const room = await rooms.openDirect({ duckId: "one", name: "One" })

    for (const change of [
      () => rooms.channel(room.id),
      () => rooms.setSettings({ roomId: room.id, settings: { description: "mine" } }),
      () => rooms.addDuck(room.id, "two"),
      () => rooms.removeDuck(room.id, "one"),
    ]) {
      await expect(change()).rejects.toMatchObject({ code: "invalid" })
    }
    expect(await rooms.get(room.id)).toEqual(room)
  })

  test("after it is deleted, opening makes a new room under a new id", async () => {
    const documents = openDocumentStore({ engine: scriptedEngine() })
    const rooms = openRoomStore({ documents })
    const first = await rooms.openDirect({ duckId: "one", name: "One" })
    await documents.commit({ retires: [{ kind: "room", id: first.id }] })

    const second = await rooms.openDirect({ duckId: "one", name: "One" })

    expect(second.id).not.toBe(first.id)
    expect(await rooms.list()).toEqual([second])
  })
})

describe("unread marks", () => {
  test("a room with no tabs still has the chat's mark, and reading the room moves it (§4)", async () => {
    const rooms = roomStore()
    const room = await rooms.create({ name: "bare" })

    expect(await rooms.markIds(room.id)).toEqual([CHAT_MARK])
    expect(await rooms.markRead(room.id)).toEqual([{ roomId: room.id, tabId: CHAT_MARK, at: AT }])
    expect(await rooms.unread(room.id)).toEqual([{ roomId: room.id, tabId: CHAT_MARK, at: AT }])
  })

  test("the chat's mark comes before each tab's, and another room's tabs are left alone", async () => {
    const rooms = roomStore()
    const [room, other] = await Promise.all([rooms.create({ name: "one" }), rooms.create({ name: "two" })])
    const tab = await rooms.createTab({ roomId: room.id, type: "files", title: "files" })
    await rooms.createTab({ roomId: other.id, type: "files", title: "files" })

    expect(await rooms.markIds(room.id)).toEqual([CHAT_MARK, tab.id])
    expect((await rooms.markRead(room.id)).map((mark) => mark.tabId)).toEqual([CHAT_MARK, tab.id])
    expect(await rooms.unread(other.id)).toEqual([])
  })

  test("a room that is gone has nothing to mark", async () => {
    const engine = scriptedEngine()
    const commits = spyOn(engine, "commit")
    const rooms = openRoomStore({ documents: openDocumentStore({ engine }) })
    expect(await rooms.markIds("room_gone")).toEqual([])
    expect(await rooms.markRead("room_gone")).toEqual([])
    expect(commits).not.toHaveBeenCalled()
    expect(await rooms.unread("room_gone")).toEqual([])
  })
})

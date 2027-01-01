import { describe, expect, test } from "bun:test"

import {
  ChangeRecordSchema,
  CHAT_MARK,
  directDuckId,
  directWith,
  isChannel,
  isChannelTab,
  markIdsOf,
  requireChannel,
  RoomLayoutSchema,
  RoomSchema,
  RoomSettingsSchema,
  readRoomLayout,
  roomKindOf,
  roomLabel,
  roomPhrase,
  roomsInOrder,
  updatedRoomLayout,
  TabSchema,
  tabsInOrder,
  WakeRequestSchema,
} from "../src/room"

describe("RoomSchema", () => {
  test("accepts a room with a roster and a fan-out", () => {
    const room = RoomSchema.parse({
      id: "room-1",
      name: "thinking about the importer",
      duckIds: ["socrates", "grace"],
      fanOutPerSave: 1,
    })
    expect(room.duckIds).toEqual(["socrates", "grace"])
  })

  test("rejects a non-positive fan-out", () => {
    expect(() => RoomSchema.parse({ id: "r", name: "r", duckIds: [], fanOutPerSave: 0 })).toThrow()
  })
})

describe("room kinds", () => {
  const stored = { id: "r", name: "Ada", duckIds: ["ada"], fanOutPerSave: 1 }
  const channel = RoomSchema.parse(stored)
  const direct = RoomSchema.parse({ ...stored, kind: "direct" })

  test("a stored room with no kind is a channel", () => {
    expect(channel.kind).toBeUndefined()
    expect(roomKindOf(channel)).toBe("channel")
    expect(isChannel(channel)).toBe(true)
    expect(roomKindOf(undefined)).toBe("channel")
    expect(roomKindOf(direct)).toBe("direct")
    expect(isChannel(direct)).toBe(false)
    expect(RoomSchema.safeParse({ ...stored, kind: "group" }).success).toBe(false)
  })

  test("the kind is not a setting", () => {
    expect(RoomSettingsSchema.partial().safeParse({ kind: "direct" }).success).toBe(false)
  })

  test("channels come before direct messages, and each group keeps its order", () => {
    const rooms = [
      { id: "a", kind: "direct" as const },
      { id: "b" },
      { id: "c", kind: "direct" as const },
      { id: "d", kind: "channel" as const },
    ]
    expect(roomsInOrder(rooms).map((room) => room.id)).toEqual(["b", "d", "a", "c"])
  })

  test("the direct message with a duck is not a channel that holds it, nor another duck's", () => {
    const other = { ...direct, id: "other", duckIds: ["grace"] }
    expect(directWith([channel, other, direct], "ada")).toBe(direct)
    expect(directDuckId(other)).toBe("grace")
    expect(directWith([channel, other], "ada")).toBeUndefined()
  })

  test("only a channel takes channel changes", () => {
    expect(requireChannel(channel)).toBe(channel)
    expect(() => requireChannel(direct)).toThrow("holds one duck")
  })

  test("the chat's mark comes before its tabs'", () => {
    expect(markIdsOf([])).toEqual([CHAT_MARK])
    expect(markIdsOf([{ id: "files" }])).toEqual([CHAT_MARK, "files"])
  })

  test("a channel is labelled by its name, a direct message by its duck's current name", () => {
    expect(roomLabel(channel, () => "Grace")).toBe("#Ada")
    expect(roomLabel(direct, (id) => (id === "ada" ? "Ada" : undefined))).toBe("Ada")
    expect(roomLabel(direct, () => "Ada Lovelace")).toBe("Ada Lovelace")
    expect(roomLabel(direct, () => undefined)).toBe("Ada")
  })

  test("a sentence about a direct message names the chat, not its duck", () => {
    expect(roomPhrase("channel", "#Ada")).toBe("#Ada")
    expect(roomPhrase("direct", "Ada")).toBe("direct message with Ada")
  })
})

describe("room layouts", () => {
  const group = { id: "work", panels: ["files", "pages"], active: "files", edge: "center", size: 1, order: 0 }
  const layout = { schema: 1, groups: [group], activeGroup: group.id, collapsed: ["sidebar", "file-tree"] }

  test("a damaged layout survives room changes until an explicit reset", () => {
    const room = RoomSchema.parse({
      id: "r", name: "Room", duckIds: [], fanOutPerSave: 1, layout: { schema: 42 },
    })
    expect(readRoomLayout(room)).toBeNull()
    expect(room.layout).toEqual({ schema: 42 })
    const input = { roomId: room.id, layout: RoomLayoutSchema.parse(layout) }
    expect(() => updatedRoomLayout(room, { ...input, expectedRevision: 0 })).toThrow("conflict")
    const reset = updatedRoomLayout(room, { ...input, expectedRevision: null })
    expect(reset).toEqual({ ...input.layout, revision: 1 })
    expect(() => updatedRoomLayout({ ...room, layout: reset }, { ...input, expectedRevision: null }))
      .toThrow("conflict")
  })

  test("rejects ambiguous groups, invalid sizes, unsupported versions and unavailable active keys", () => {
    for (const change of [
      { schema: 2 }, { activeGroup: "absent" }, { groups: [] },
      { groups: [group, { ...group, panels: ["chat"], active: "chat" }] },
      { groups: [group, { ...group, id: "two" }] },
      ...[
        { active: "missing" }, { panels: ["files", "files"] }, { edge: "top" },
        { size: 0 }, { size: -1 }, { size: Infinity }, { order: -1 },
      ].map((patch) => ({ groups: [{ ...group, ...patch }] })),
    ]) {
      expect(RoomLayoutSchema.safeParse({ ...layout, ...change }).success).toBe(false)
    }
  })
})

describe("ChangeRecordSchema", () => {
  test("a deletion is a change record with no diff (§4)", () => {
    const change = ChangeRecordSchema.parse({
      id: "chg-1",
      roomId: "room-1",
      path: "src/importer.ts",
      at: 1_700_000_000_000,
      hash: "abc",
      deleted: true,
    })
    expect(change.deleted).toBe(true)
    expect(change.diff).toBeUndefined()
  })
})

describe("TabSchema", () => {
  test("a canvas tab records the renderer that draws it, so nothing parses its type (§6)", () => {
    const tab = TabSchema.parse({
      id: "tab-1",
      roomId: "room-1",
      duckId: "duck-1",
      type: "html",
      renderer: "html",
      title: "Page",
    })
    expect(tab.renderer).toBe("html")
    expect(
      TabSchema.parse({ id: "t", roomId: "r", duckId: "d", type: "markdown", title: "N" })
        .renderer,
    ).toBeUndefined()
    // A tab with no duck is one the channel has by itself (§6).
    expect(isChannelTab(TabSchema.parse({ id: "t", roomId: "r", type: "files", title: "files" }))).toBe(
      true,
    )
    expect(() =>
      TabSchema.parse({
        id: "t",
        roomId: "r",
        duckId: "d",
        type: "svg",
        renderer: "svg",
        title: "S",
      }),
    ).toThrow()
  })
})

describe("WakeRequestSchema", () => {
  test("an input is optional; the router supplies the digest", () => {
    expect(WakeRequestSchema.parse({ duckId: "grace" }).input).toBeUndefined()
    expect(WakeRequestSchema.parse({ duckId: "grace", input: "look" }).input).toBe("look")
  })

  test("rejects an empty duck id", () => {
    expect(() => WakeRequestSchema.parse({ duckId: "" })).toThrow()
  })
})

describe("tabsInOrder", () => {
  test("puts the channel's own tabs before the ducks', and keeps each group as it came (§6)", () => {
    const tabs = [
      { id: "a", duckId: "canvas" },
      { id: "files" },
      { id: "b", duckId: "explainer" },
      { id: "other" },
    ]
    expect(tabsInOrder(tabs).map((tab) => tab.id)).toEqual(["files", "other", "a", "b"])
  })
})

import { describe, expect, test } from "bun:test"

import {
  ChangeRecordSchema,
  isChannelTab,
  RoomSchema,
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

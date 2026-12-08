import { describe, expect, test } from "bun:test"

import { EMPTY_LIVE, addPart, liveTurnOf, liveTurnsIn, partsOf, settle, turnEdge } from "./live"

const ROOM = "room_1"
const DUCK = "loop"
const TURN = "turn_1"

const text = (value: string) => ({ type: "text" as const, text: value })

describe("live turns", () => {
  test("a started edge opens the row before any part lands", () => {
    const live = turnEdge(EMPTY_LIVE, { roomId: ROOM, duckId: DUCK, turnId: TURN, state: "started" }, 10)
    const turn = liveTurnOf(live, ROOM, DUCK)

    expect(turn?.turnId).toBe(TURN)
    expect(partsOf(turn!)).toEqual([])
    expect(liveTurnsIn(live, ROOM)).toHaveLength(1)
  })

  test("a part lands at the slot the core names, not at the end", () => {
    const opened = turnEdge(EMPTY_LIVE, { roomId: ROOM, duckId: DUCK, turnId: TURN, state: "started" }, 10)
    const live = addPart(opened, { roomId: ROOM, duckId: DUCK, turnId: TURN, slot: 1, part: text("second") }, 20)

    expect(partsOf(liveTurnOf(live, ROOM, DUCK)!)).toEqual([text("second")])
    expect(liveTurnOf(live, ROOM, DUCK)?.at).toBe(10)
  })

  test("a settled edge closes a turn that posted nothing, and only its own turn", () => {
    const opened = turnEdge(EMPTY_LIVE, { roomId: ROOM, duckId: DUCK, turnId: TURN, state: "started" }, 10)
    const elsewhere = turnEdge(opened, { roomId: ROOM, duckId: "other", turnId: "turn_2", state: "started" }, 11)

    const closed = turnEdge(elsewhere, { roomId: ROOM, duckId: DUCK, turnId: TURN, state: "settled" }, 30)

    expect(liveTurnOf(closed, ROOM, DUCK)).toBeUndefined()
    expect(liveTurnOf(closed, ROOM, "other")?.turnId).toBe("turn_2")
  })

  test("the message the turn posts closes it, and no other duck's does", () => {
    const live = addPart(
      turnEdge(EMPTY_LIVE, { roomId: ROOM, duckId: DUCK, turnId: TURN, state: "started" }, 10),
      { roomId: ROOM, duckId: DUCK, turnId: TURN, slot: 0, part: text("done") },
      20,
    )
    const stranger = settle(live, [
      {
        kind: "room-log-segment",
        id: `${ROOM}:1`,
        version: 1,
        body: { roomId: ROOM, index: 1, messages: [{ id: "m1", roomId: ROOM, author: "other", at: 5, parts: [text("hi")] }] },
      },
    ])

    expect(liveTurnOf(stranger, ROOM, DUCK)?.turnId).toBe(TURN)

    const landed = settle(live, [
      {
        kind: "room-log-segment",
        id: `${ROOM}:1`,
        version: 1,
        body: { roomId: ROOM, index: 1, messages: [{ id: "m2", roomId: ROOM, author: DUCK, at: 25, parts: [text("done")] }] },
      },
    ])

    expect(liveTurnOf(landed, ROOM, DUCK)).toBeUndefined()
  })
})

/**
 * A part arriving at its slot (§11): the core names the index the part will keep
 * in the message the turn posts, so the client fills that slot and leaves the
 * ones before it empty. The row is later replaced in place, never appended to.
 */
describe("a part at its named slot", () => {
  test("lands in the slot the core named, leaving the earlier ones empty", () => {
    const opened = turnEdge(EMPTY_LIVE, { roomId: ROOM, duckId: DUCK, turnId: TURN, state: "started" }, 10)
    const live = addPart(
      opened,
      { roomId: ROOM, duckId: DUCK, turnId: TURN, slot: 2, part: text("third") },
      20,
    )

    const turn = liveTurnOf(live, ROOM, DUCK)
    expect(turn?.parts).toHaveLength(3)
    expect(turn?.parts[0]).toBeUndefined()
    expect(turn?.parts[1]).toBeUndefined()
    // A reader sees the parts the core has written, in slot order, with the holes gone.
    expect(partsOf(turn!)).toEqual([text("third")])
  })
})

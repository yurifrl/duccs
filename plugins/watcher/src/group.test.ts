import { describe, expect, test } from "bun:test"

import { SAVE_GROUP_CEILING_MS, SAVE_GROUP_QUIET_MS } from "@duck/contracts"

import { createGrouping, type GroupTimers } from "./group"

/**
 * A clock the test drives: timers due before the target run in time order, and a
 * timer armed by a timer runs inside the same advance, the way a real one would.
 */
function fakeClock(): { timers: GroupTimers; advance: (ms: number) => void } {
  let now = 0
  let nextId = 1
  const pending = new Map<number, { at: number; run: () => void }>()
  return {
    timers: {
      set(delayMs, run) {
        const id = nextId
        nextId += 1
        pending.set(id, { at: now + delayMs, run })
        return id
      },
      clear(handle) {
        pending.delete(handle as number)
      },
    },
    advance(ms) {
      const target = now + ms
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((left, right) => left[1].at - right[1].at)[0]
        if (!due) break
        pending.delete(due[0])
        now = due[1].at
        due[1].run()
      }
      now = target
    },
  }
}

interface Recorded {
  opens: { roomId: string; path: string; at: number }[]
  settles: { roomId: string; path: string; at: number }[]
}

function setup(): { clock: ReturnType<typeof fakeClock>; recorded: Recorded; grouping: ReturnType<typeof createGrouping> } {
  const clock = fakeClock()
  const recorded: Recorded = { opens: [], settles: [] }
  const grouping = createGrouping(
    {
      open(roomId, path, at) {
        recorded.opens.push({ roomId, path, at })
      },
      settle(roomId, path, at) {
        recorded.settles.push({ roomId, path, at })
      },
    },
    clock.timers,
  )
  return { clock, recorded, grouping }
}

describe("grouping a save", () => {
  test("an editor's burst of events is one open and one settle, after the quiet window", () => {
    const { clock, recorded, grouping } = setup()

    grouping.note("room", "src/a.ts", 0)
    clock.advance(40)
    grouping.note("room", "src/a.ts", 40)
    clock.advance(40)
    grouping.note("room", "src/a.ts", 80)

    clock.advance(SAVE_GROUP_QUIET_MS - 1)
    expect(recorded.settles).toEqual([])
    expect(recorded.opens).toEqual([{ roomId: "room", path: "src/a.ts", at: 0 }])

    clock.advance(1)
    expect(recorded.settles).toEqual([
      { roomId: "room", path: "src/a.ts", at: 80 + SAVE_GROUP_QUIET_MS },
    ])
    expect(recorded.opens).toHaveLength(1)
  })

  test("the ceiling settles a save whose quiet window never elapses", () => {
    const { clock, recorded, grouping } = setup()

    let at = 0
    grouping.note("room", "src/a.ts", at)
    while (at + 100 < SAVE_GROUP_CEILING_MS) {
      clock.advance(100)
      at += 100
      grouping.note("room", "src/a.ts", at)
    }
    expect(recorded.settles).toEqual([])

    clock.advance(SAVE_GROUP_CEILING_MS - at)
    expect(recorded.settles).toEqual([
      { roomId: "room", path: "src/a.ts", at: SAVE_GROUP_CEILING_MS },
    ])
    expect(recorded.opens).toHaveLength(1)
  })

  test("two files settle as two saves", () => {
    const { clock, recorded, grouping } = setup()

    grouping.note("room", "src/a.ts", 0)
    grouping.note("room", "src/b.ts", 0)

    clock.advance(SAVE_GROUP_QUIET_MS)
    expect(recorded.opens).toHaveLength(2)
    expect(recorded.settles.map((settle) => settle.path)).toEqual(["src/a.ts", "src/b.ts"])
  })

  test("dispose cancels what is open and settles nothing", () => {
    const { clock, recorded, grouping } = setup()

    grouping.note("room", "src/a.ts", 0)
    grouping.dispose()
    clock.advance(SAVE_GROUP_CEILING_MS * 2)

    expect(recorded.settles).toEqual([])
  })
})

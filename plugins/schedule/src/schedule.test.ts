import { describe, expect, test } from "bun:test"

import { SCHEDULE_MIN_INTERVAL_MS, lastDue, nextDue, parseEvery, type Every } from "./schedule"
import { scheduleTrigger } from "./trigger"
const MINUTE = 60_000

/** One `every` the fixtures assume the contract accepts; a refusal is a broken fixture. */
function every(text: string): Every {
  const parsed = parseEvery(text)
  if ("error" in parsed) throw new Error(`the fixture "${text}" must read: ${parsed.error}`)
  return parsed
}

describe("parseEvery", () => {
  test("a gap is read in the unit its author wrote", () => {
    expect(every("5m")).toEqual({ kind: "interval", intervalMs: 5 * MINUTE })
    expect(every("90s")).toEqual({ kind: "interval", intervalMs: 90_000 })
    expect(every("2h")).toEqual({ kind: "interval", intervalMs: 2 * 60 * MINUTE })
    expect(every(" 1d ")).toEqual({ kind: "interval", intervalMs: 24 * 60 * MINUTE })
  })

  test("a gap under the contract's floor is refused, the floor itself is not", () => {
    expect(parseEvery("30s")).toEqual({
      error: `"30s" is shorter than the ${SCHEDULE_MIN_INTERVAL_MS / MINUTE}-minute floor`,
    })
    expect(parseEvery("59999ms")).toEqual({
      error: `"59999ms" is shorter than the 1-minute floor`,
    })
    expect(every("60000ms")).toEqual({ kind: "interval", intervalMs: SCHEDULE_MIN_INTERVAL_MS })
  })

  test("text that is neither a gap nor a cron expression is refused with what it was", () => {
    expect(parseEvery("whenever")).toEqual({
      error: `"whenever" is neither an interval like "5m" nor a cron expression`,
    })
    expect(parseEvery("5 m")).toEqual({
      error: `"5 m" is neither an interval like "5m" nor a cron expression`,
    })
    expect(parseEvery("  ")).toEqual({
      error: `a schedule needs an interval, such as "5m" or "0 9 * * 1"`,
    })
  })

  test("a cron expression is carried as written", () => {
    expect(every("0 9 * * 1")).toEqual({ kind: "cron", expression: "0 9 * * 1" })
    expect(every("@hourly")).toEqual({ kind: "cron", expression: "@hourly" })
  })
})

describe("nextDue", () => {
  test("a gap is exactly one gap past the instant it counts from", () => {
    expect(nextDue(every("5m"), 1_000)).toBe(1_000 + 5 * MINUTE)
  })

  test("a cron expression answers an instant strictly after its reference", () => {
    // Monday 9:00 in local time, the unit a cron field is written in (§3).
    const after = new Date(2026, 0, 1, 12, 0, 0).getTime()
    const due = nextDue(every("0 9 * * 1"), after)
    if (due === undefined) throw new Error("Monday 09:00 has a next window")
    const at = new Date(due)
    expect(due).toBeGreaterThan(after)
    expect(at.getDay()).toBe(1)
    expect(at.getHours()).toBe(9)
    expect(at.getMinutes()).toBe(0)

    // The same instant asked a second time walks forward instead of repeating.
    const second = nextDue(every("0 9 * * 1"), due)
    expect(second).toBeGreaterThan(due)
  })

  test("a cron expression that never matches has no next window", () => {
    expect(nextDue(every("0 0 31 2 *"), Date.now())).toBeUndefined()
  })
})

describe("lastDue", () => {
  test("one window gone by is a window, half of one is not", () => {
    const interval = every("5m")
    expect(lastDue(interval, 0, 5 * MINUTE)).toBe(5 * MINUTE)
    expect(lastDue(interval, 0, 5 * MINUTE - 1)).toBeUndefined()
  })

  test("however many windows were slept through, the answer is the last one", () => {
    const interval = every("5m")
    expect(lastDue(interval, 0, 50 * MINUTE)).toBe(50 * MINUTE)
  })

  test("a cron expression answers the newest window it came due at", () => {
    const cron = every("0 9 * * 1")
    const at = new Date(2026, 0, 12, 9, 30, 0).getTime()
    const due = lastDue(cron, new Date(2026, 0, 5, 8, 0, 0).getTime(), at)
    expect(due).toBe(new Date(2026, 0, 12, 9, 0, 0).getTime())
  })
})

describe("scheduleTrigger", () => {
  test("validate keeps the interval its author wrote", () => {
    expect(scheduleTrigger.validate({ every: "5m" })).toEqual({ every: "5m" })
    expect(scheduleTrigger.validate({ kind: "schedule", every: " 2h " })).toEqual({ every: "2h" })
  })

  test("describe names the gap and the cron in their own words", () => {
    expect(scheduleTrigger.describe({ every: "5m" })).toBe("every 5m")
    expect(scheduleTrigger.describe({ every: "0 9 * * 1" })).toBe("cron 0 9 * * 1")
  })

  test("an unknown schedule is refused, not described", () => {
    expect(() => scheduleTrigger.describe({ every: "whenever" })).toThrow(
      `"whenever" is neither an interval like "5m" nor a cron expression`,
    )
    expect(() => scheduleTrigger.validate({ every: "whenever" })).toThrow(
      `"whenever" is neither an interval like "5m" nor a cron expression`,
    )
  })

  test("a gap under the floor and a config with no interval are both refused", () => {
    expect(() => scheduleTrigger.validate({ every: "10s" })).toThrow("1-minute floor")
    expect(() => scheduleTrigger.describe({ every: "10s" })).toThrow("1-minute floor")
    expect(() => scheduleTrigger.validate({})).toThrow("a schedule needs an interval")
    expect(() => scheduleTrigger.describe(undefined)).toThrow("a schedule needs an interval")
  })
})

import { MIN_SCHEDULE_MS } from "@duck/contracts"

/**
 * The interval floor §3 puts on a routine's schedule. The number lives in the
 * contract's limits; this name only keeps the trigger's refusals and tests
 * reading under their own vocabulary.
 */
export const SCHEDULE_MIN_INTERVAL_MS = MIN_SCHEDULE_MS

/** One minute, the unit an `every` of `"5m"` counts in; the floor's unit too. */
const MINUTE_MS = 60_000

/** How an `every` string is read: a repeating gap, or a cron expression (§3). */
export type Every =
  | { kind: "interval"; intervalMs: number }
  | { kind: "cron"; expression: string }

/** One parsed `every`, or why it cannot be read: the trigger's refusals (§3). */
export type ParsedEvery = Every | { error: string }

/** An `every` that is a number and one of `ms`, `s`, `m`, `h`, `d`, with no sign or space. */
const INTERVAL = /^(\d+)(ms|s|m|h|d)$/

/** The gap one interval unit stands for, in ms. */
const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: MINUTE_MS,
  h: 60 * MINUTE_MS,
  d: 24 * 60 * MINUTE_MS,
}

/**
 * Reads a routine's `every` (§3): `"30s"`, `"5m"`, `"2h"`, `"1d"` for a gap, or
 * any cron expression Bun's parser takes. An interval below
 * `MIN_SCHEDULE_MS` is refused rather than clamped — a duck that asked to run
 * every second is a mistake worth showing, not a minute's work worth doing.
 */
export function parseEvery(every: string): ParsedEvery {
  const text = every.trim()
  if (text === "") return { error: "a schedule needs an interval, such as \"5m\" or \"0 9 * * 1\"" }

  const interval = INTERVAL.exec(text)
  if (interval !== null) {
    const intervalMs = Number(interval[1]) * UNIT_MS[interval[2]]
    // Digits long enough to overflow are not a gap any clock can keep; refusing
    // them here keeps `Infinity` out of the timer arithmetic below (§3).
    if (!Number.isFinite(intervalMs)) return { error: `"${text}" is too long to read as a gap` }
    if (intervalMs < SCHEDULE_MIN_INTERVAL_MS) {
      return {
        error: `"${text}" is shorter than the ${SCHEDULE_MIN_INTERVAL_MS / MINUTE_MS}-minute floor`,
      }
    }
    return { kind: "interval", intervalMs }
  }

  // Not an interval we read, so it is either a cron expression or a typo of
  // one; the parser is the only honest judge and it says so by throwing (§3).
  try {
    Bun.cron.parse(text, 0)
  } catch {
    return { error: `"${text}" is neither an interval like "5m" nor a cron expression` }
  }
  return { kind: "cron", expression: text }
}

/**
 * The first instant after `afterMs` the schedule is due (§3). Bun's parser
 * answers the match after its reference instant, except when that instant is a
 * match itself — `@hourly` at the top of the hour answers the hour it is in —
 * so one retry past that answer covers it, and the walk stays bounded instead
 * of spinning on an expression the parser cannot advance.
 */
export function nextDue(every: Every, afterMs: number): number | undefined {
  if (every.kind === "interval") return afterMs + every.intervalMs

  let cursor = afterMs
  for (let step = 0; step < 2; step += 1) {
    const match = Bun.cron.parse(every.expression, cursor)
    if (match === null) return undefined
    const at = match.getTime()
    if (at > afterMs) return at
    cursor = at + 1
  }
  return undefined
}

/**
 * Whether a window went by unobserved between `lastMs` and `nowMs` (§3, §5):
 * the one answer a check timer needs after a sleep, since a machine that was
 * closed for hours must not fire every window it slept through.
 */
export function dueSince(every: Every, lastMs: number, nowMs: number): boolean {
  const due = nextDue(every, lastMs)
  return due !== undefined && due <= nowMs
}

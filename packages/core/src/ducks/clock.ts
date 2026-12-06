/**
 * Where a turn's milliseconds went (§8): the reaction record's timings, and the
 * numbers the drive script prints. One clock per conversation, because a duck
 * runs one turn at a time in a room; a turn that starts clears the last one.
 */

/** The steps a turn is measured at, in the order they happen. */
export const TURN_STEPS = [
  "event",
  "routed",
  "submitted",
  "firstToken",
  "firstCall",
  "partCommitted",
  "posted",
] as const

export type TurnStep = (typeof TURN_STEPS)[number]

export type TurnTimings = Partial<Record<TurnStep, number>>

export interface TurnClock {
  /** The event's own arrival, which every later mark is an offset from (§4). */
  start(conversationId: string, at?: number): void
  /** The first time a step is seen wins, so a second tool call does not move it (§5). */
  mark(conversationId: string, step: TurnStep, at?: number): void
  /** What was marked, and forgets the turn. */
  take(conversationId: string): TurnTimings
}

/** How many unfinished turns the clock holds before it drops the oldest (§5). */
const KEEP = 256

export function createTurnClock(): TurnClock {
  const open = new Map<string, TurnTimings>()

  return {
    start(conversationId, at) {
      open.delete(conversationId)
      open.set(conversationId, { event: at ?? Date.now() })
      while (open.size > KEEP) {
        const oldest = open.keys().next().value
        if (oldest === undefined) break
        open.delete(oldest)
      }
    },

    mark(conversationId, step, at) {
      const timings = open.get(conversationId)
      if (timings === undefined || timings[step] !== undefined) return
      timings[step] = at ?? Date.now()
    },

    take(conversationId) {
      const timings = open.get(conversationId) ?? {}
      open.delete(conversationId)
      return timings
    },
  }
}

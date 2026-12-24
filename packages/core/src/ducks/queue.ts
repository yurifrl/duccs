/**
 * One turn at a time per duck per room, with a single coalescing slot (§4). A
 * wake that lands while its duck is running does not queue behind the run: it
 * takes the slot, and the newest input replaces the one already waiting. That is
 * what makes a burst of saves one turn instead of a backlog.
 *
 * Different ducks run their turns at the same time. A room lets only so many of
 * them run at once (`roomLimit`); the next one starts when a place frees, in the
 * order they were offered.
 */

/** What the queue holds for one conversation, as the reaction record states it (§8). */
export type QueueState = "idle" | "running" | "queued"

/** The turn offered: its conversation, and the room whose places it runs in. */
export interface QueuedTurn {
  conversationId: string
  roomId: string
}

/** One active slot as a debug view reads it. */
export interface QueueEntry {
  conversationId: string
  roomId: string
  state: Exclude<QueueState, "idle">
}

export interface TurnQueue {
  /**
   * Offers work for one conversation. Runs now when the conversation is idle,
   * and otherwise replaces whatever waits in its slot; `onDropped` is what tells
   * the replaced offer, so a superseded turn settles instead of waiting forever.
   */
  offer(turn: QueuedTurn, run: () => Promise<void>, onDropped?: () => void): void
  /** Resolves when nothing is running or waiting for the conversation, or all of them. */
  idle(conversationId?: string): Promise<void>
  /** Turns running right now. */
  running(): number
  /** One conversation's place in the queue: nothing, running, or waiting behind it. */
  state(conversationId: string): QueueState
  /** Every conversation with a running or waiting turn, and the room places per room. */
  snapshot(): { roomLimit: number; entries: QueueEntry[] }
}

interface Slot {
  roomId: string
  run?: () => Promise<void>
  onDropped?: () => void
  running: boolean
  drain: Promise<void>
  settle: () => void
}

export interface TurnQueueOptions {
  /** Called when a turn throws; a failed turn never stops the next one (§4). */
  onError?: (conversationId: string, error: unknown) => void
  /** How many turns one room runs at once; the caller says, the queue holds no number of its own (§4). */
  roomLimit: number
}

export function createTurnQueue(options: TurnQueueOptions): TurnQueue {
  const { roomLimit } = options
  const slots = new Map<string, Slot>()
  /** The conversations with a turn to start, per room, in the order they were offered. */
  const waiting = new Map<string, Set<string>>()

  function slotFor(turn: QueuedTurn): Slot {
    const existing = slots.get(turn.conversationId)
    if (existing !== undefined) return existing
    let settle = () => {}
    const drain = new Promise<void>((resolve) => {
      settle = resolve
    })
    const slot: Slot = { roomId: turn.roomId, running: false, drain, settle }
    slots.set(turn.conversationId, slot)
    return slot
  }

  function runningIn(roomId: string): number {
    let count = 0
    for (const slot of slots.values()) if (slot.running && slot.roomId === roomId) count += 1
    return count
  }

  function wait(conversationId: string, slot: Slot): void {
    const line = waiting.get(slot.roomId) ?? new Set<string>()
    line.add(conversationId)
    waiting.set(slot.roomId, line)
  }

  /** Starts the turns waiting in one room, oldest first, while the room has a place. */
  function fill(roomId: string): void {
    const line = waiting.get(roomId)
    if (line === undefined) return
    for (const conversationId of line) {
      if (runningIn(roomId) >= roomLimit) return
      line.delete(conversationId)
      const slot = slots.get(conversationId)
      if (slot !== undefined) start(conversationId, slot)
    }
    if (line.size === 0) waiting.delete(roomId)
  }

  function start(conversationId: string, slot: Slot): void {
    const run = slot.run
    if (run === undefined) return
    slot.run = undefined
    slot.onDropped = undefined
    slot.running = true
    void (async () => {
      try {
        await run()
      } catch (error) {
        options.onError?.(conversationId, error)
      } finally {
        slot.running = false
        if (slot.run === undefined) {
          slots.delete(conversationId)
          slot.settle()
        } else {
          wait(conversationId, slot)
        }
        fill(slot.roomId)
      }
    })()
  }

  return {
    offer(turn, run, onDropped) {
      const slot = slotFor(turn)
      // The offer that waited here never runs: it is told now, so its caller
      // reports the turn it lost instead of hanging on a promise nobody keeps.
      slot.onDropped?.()
      slot.run = run
      slot.onDropped = onDropped
      if (slot.running) return
      wait(turn.conversationId, slot)
      fill(slot.roomId)
    },

    async idle(conversationId) {
      if (conversationId !== undefined) {
        await slots.get(conversationId)?.drain
        return
      }
      while (slots.size > 0) await Promise.all([...slots.values()].map((slot) => slot.drain))
    },

    running() {
      let count = 0
      for (const slot of slots.values()) if (slot.running) count += 1
      return count
    },

    state(conversationId) {
      const slot = slots.get(conversationId)
      if (slot === undefined) return "idle"
      return slot.running ? "running" : "queued"
    },

    snapshot() {
      const entries: QueueEntry[] = []
      for (const [conversationId, slot] of slots) {
        entries.push({
          conversationId,
          roomId: slot.roomId,
          state: slot.running ? "running" : "queued",
        })
      }
      return { roomLimit, entries }
    },
  }
}

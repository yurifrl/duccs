/**
 * One turn at a time per duck per room, with a single coalescing slot (§4). A
 * wake that lands while its duck is running does not queue behind the run: it
 * takes the slot, and the newest input replaces the one already waiting. That is
 * what makes a burst of saves one turn instead of a backlog.
 */

/** What the queue holds for one conversation, as the reaction record states it (§8). */
export type QueueState = "idle" | "running" | "queued"

export interface TurnQueue {
  /**
   * Offers work for one conversation. Runs now when the conversation is idle,
   * and otherwise replaces whatever waits in its slot; `onDropped` is what tells
   * the replaced offer, so a superseded turn settles instead of waiting forever.
   */
  offer(conversationId: string, run: () => Promise<void>, onDropped?: () => void): void
  /** Resolves when nothing is running or waiting for the conversation, or all of them. */
  idle(conversationId?: string): Promise<void>
  /** Turns running right now. */
  running(): number
  /** One conversation's place in the queue: nothing, running, or waiting behind it. */
  state(conversationId: string): QueueState
}

interface Slot {
  run?: () => Promise<void>
  onDropped?: () => void
  running: boolean
  drain: Promise<void>
  settle: () => void
}

export interface TurnQueueOptions {
  /** Called when a turn throws; a failed turn never stops the next one (§4). */
  onError?: (conversationId: string, error: unknown) => void
}

export function createTurnQueue(options: TurnQueueOptions = {}): TurnQueue {
  const slots = new Map<string, Slot>()

  function slotFor(conversationId: string): Slot {
    const existing = slots.get(conversationId)
    if (existing !== undefined) return existing
    let settle = () => {}
    const drain = new Promise<void>((resolve) => {
      settle = resolve
    })
    const slot: Slot = { running: false, drain, settle }
    slots.set(conversationId, slot)
    return slot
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
          start(conversationId, slot)
        }
      }
    })()
  }

  return {
    offer(conversationId, run, onDropped) {
      const slot = slotFor(conversationId)
      // The offer that waited here never runs: it is told now, so its caller
      // reports the turn it lost instead of hanging on a promise nobody keeps.
      slot.onDropped?.()
      slot.run = run
      slot.onDropped = onDropped
      if (!slot.running) start(conversationId, slot)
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
  }
}

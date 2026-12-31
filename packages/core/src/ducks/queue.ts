import { MAX_PENDING_MANUAL_TURNS } from "@duck/contracts"

/** One active turn per conversation. Room places rotate among runnable conversations. */
export type QueueState = "idle" | "running" | "queued"
export type DropReason = "busy" | "interrupted"

export interface QueuedTurn {
  conversationId: string
  roomId: string
  /** Saves and routines coalesce by default. A suggestion identifies equivalent work. */
  lane?: "manual" | "routine" | { suggestion: string }
  signal?: AbortSignal
}

export interface QueueEntry {
  conversationId: string
  roomId: string
  state: Exclude<QueueState, "idle">
}

export interface TurnQueue {
  /** A declined or displaced offer always receives one terminal reason. */
  offer(turn: QueuedTurn, run: (signal: AbortSignal) => Promise<void>, onDropped?: (reason: DropReason) => void): boolean
  cancel(conversationId: string): void
  /** Sets how many turns one room runs at once, and starts what a raised limit lets in. */
  limit(roomId: string, turns: number): void
  close(): void
  idle(conversationId?: string): Promise<void>
  running(): number
  state(conversationId: string): QueueState
  snapshot(): { roomLimit: number; entries: QueueEntry[] }
}

interface Pending {
  run(signal: AbortSignal): Promise<void>
  drop(reason: DropReason): void
  detach(): void
  signal?: AbortSignal
  suggestion?: string
}

interface Slot {
  roomId: string
  manual: Pending[]
  routine?: Pending
  suggestion?: Pending
  active?: AbortController
  drain: Promise<void>
  settle(): void
}

export interface TurnQueueOptions {
  onError?: (conversationId: string, error: unknown) => void
  roomLimit: number
}

export function createTurnQueue(options: TurnQueueOptions): TurnQueue {
  const { roomLimit } = options
  const slots = new Map<string, Slot>()
  const waiting = new Map<string, Set<string>>()
  const running = new Map<string, number>()
  /** The rooms that set a limit of their own. */
  const limits = new Map<string, number>()
  let closed = false

  /** Starts the turns waiting in one room, oldest first, while the room has a place. */
  function fill(roomId: string): void {
    const line = waiting.get(roomId)
    if (closed || !line) return
    for (const next of line) {
      if ((running.get(roomId) ?? 0) >= (limits.get(roomId) ?? roomLimit)) return
      line.delete(next)
      const ready = slots.get(next)
      if (ready) void start(next, ready)
    }
    if (!line.size) waiting.delete(roomId)
  }

  function slotFor(turn: QueuedTurn): Slot {
    const existing = slots.get(turn.conversationId)
    if (existing) return existing
    let settle!: () => void
    const drain = new Promise<void>((resolve) => { settle = resolve })
    const slot: Slot = { roomId: turn.roomId, manual: [], drain, settle }
    slots.set(turn.conversationId, slot)
    return slot
  }

  function schedule(id: string, slot: Slot): void {
    if (slot.active) return
    const line = waiting.get(slot.roomId) ?? new Set<string>()
    if (slot.manual.length || slot.routine || slot.suggestion) {
      line.add(id)
      waiting.set(slot.roomId, line)
    } else {
      line.delete(id)
      slots.delete(id)
      slot.settle()
    }
    fill(slot.roomId)
  }

  async function start(id: string, slot: Slot): Promise<void> {
    const job = slot.manual.shift() ?? slot.suggestion ?? slot.routine
    if (!job) return
    if (job === slot.suggestion) slot.suggestion = undefined
    if (job === slot.routine) slot.routine = undefined
    job.detach()
    const controller = new AbortController()
    slot.active = controller
    running.set(slot.roomId, (running.get(slot.roomId) ?? 0) + 1)
    try {
      await job.run(job.signal ? AbortSignal.any([controller.signal, job.signal]) : controller.signal)
    } catch (error) {
      options.onError?.(id, error)
    } finally {
      slot.active = undefined
      const remaining = (running.get(slot.roomId) ?? 1) - 1
      if (remaining > 0) running.set(slot.roomId, remaining)
      else running.delete(slot.roomId)
      schedule(id, slot)
    }
  }

  function cancel(id: string): void {
    const slot = slots.get(id)
    if (!slot) return
    const pending = [...slot.manual, slot.suggestion, slot.routine]
    slot.manual = []
    slot.suggestion = slot.routine = undefined
    slot.active?.abort()
    for (const job of pending) job?.drop("interrupted")
    schedule(id, slot)
  }

  return {
    offer(turn, run, onDropped) {
      if (closed || turn.signal?.aborted) {
        onDropped?.("interrupted")
        return false
      }
      const { conversationId: id, lane, signal } = turn
      const slot = slotFor(turn)
      const abort = () => {
        if (slot.routine === job) slot.routine = undefined
        else if (slot.suggestion === job) slot.suggestion = undefined
        else slot.manual = slot.manual.filter((pending) => pending !== job)
        job.drop("interrupted")
        schedule(id, slot)
      }
      const job: Pending = {
        run, signal,
        detach: () => signal?.removeEventListener("abort", abort),
        drop(reason) {
          job.detach()
          onDropped?.(reason)
        },
      }
      if (lane === "manual") {
        if (slot.manual.length >= MAX_PENDING_MANUAL_TURNS) {
          job.drop("busy")
          return false
        }
        slot.manual.push(job)
      } else if (typeof lane === "object") {
        if (slot.suggestion && slot.suggestion.suggestion !== lane.suggestion) {
          job.drop("busy")
          return false
        }
        job.suggestion = lane.suggestion
        slot.suggestion?.drop("interrupted")
        slot.suggestion = job
      } else {
        slot.routine?.drop("interrupted")
        slot.routine = job
      }
      signal?.addEventListener("abort", abort, { once: true })
      schedule(id, slot)
      return true
    },

    cancel,
    limit(roomId, turns) {
      if (limits.get(roomId) === turns) return
      limits.set(roomId, turns)
      fill(roomId)
    },
    close() {
      closed = true
      for (const id of [...slots.keys()]) cancel(id)
      waiting.clear()
    },
    async idle(conversationId) {
      if (conversationId !== undefined) return slots.get(conversationId)?.drain
      while (slots.size) await Promise.all([...slots.values()].map((slot) => slot.drain))
    },
    running() {
      return [...running.values()].reduce((sum, count) => sum + count, 0)
    },
    state(id) {
      const slot = slots.get(id)
      return !slot ? "idle" : slot.active ? "running" : "queued"
    },
    snapshot() {
      const entries: QueueEntry[] = []
      for (const [conversationId, slot] of slots) {
        entries.push({ conversationId, roomId: slot.roomId, state: slot.active ? "running" : "queued" })
      }
      return { roomLimit, entries }
    },
  }
}

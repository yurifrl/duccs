import { randomUUID } from "node:crypto"

import {
  type HostDatabase,
  REACTION_RECORD_TTL_DAYS,
  type TurnOutcome,
} from "@duck/contracts"

import type { QueueState } from "../ducks/queue"

/**
 * The reaction record (§8): one row per duck the core woke for one change — the
 * pattern that matched and why, what its `duck.wake` hook returned, where it
 * stood in the queue, and how the turn ended with its timings. It is what makes
 * "why did this duck answer and that one not" a question the database answers.
 *
 * A table, not a document: nothing renders it and no client patch carries it, and
 * §12 gives the core host tables for exactly this. Records age out after the
 * design's window, pruned when the core opens.
 */

export interface ReactionEntry {
  id: string
  roomId: string
  /** The change record the wake belonged to, when the event was a save (§4). */
  changeId?: string
  duckId: string
  /** Why the router chose this duck: the mention, the pattern, the routine or the call. */
  why: string
  /** Where the duck's conversation stood when its turn was offered (§4). */
  queue: QueueState
  /** What the `duck.wake` hook answered: whether it dropped the turn, and the wakes it added. */
  hook: { drop: boolean; wake: string[] }
  /** How the turn ended; `dropped` is a wake its hook declined, which runs no turn (§2). */
  status: TurnOutcome["status"] | "dropped"
  tokens: number
  costUsd: number
  /** The turn's step marks, epoch ms (§8). */
  timings: Record<string, number>
  at: number
}

export interface ReactionStore {
  record(entry: Omit<ReactionEntry, "id" | "at"> & { at?: number }): Promise<void>
  /** One room's reactions, newest first. */
  list(roomId: string, limit?: number): Promise<ReactionEntry[]>
  /** Drops records older than the design's window; returns how many went (§8). */
  prune(): Promise<number>
  remove(roomId: string): Promise<void>
}

export interface ReactionStoreOptions {
  host: HostDatabase
  now?: () => number
}

/** How many reactions a listing returns unless the caller asks for another number. */
const LIST_LIMIT = 50

export function openReactionStore(options: ReactionStoreOptions): ReactionStore {
  const { host } = options
  const now = options.now ?? Date.now

  return {
    async remove(roomId) {
      await host.run("DELETE FROM reaction WHERE room_id = ?", roomId)
    },

    async record(entry) {
      await host.run(
        "INSERT INTO reaction (id, room_id, change_id, duck_id, why, queue, hook, status, tokens, cost_usd, timings, at) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        randomUUID(),
        entry.roomId,
        entry.changeId ?? null,
        entry.duckId,
        entry.why,
        entry.queue,
        JSON.stringify(entry.hook),
        entry.status,
        entry.tokens,
        entry.costUsd,
        JSON.stringify(entry.timings),
        entry.at ?? now(),
      )
    },

    async list(roomId, limit) {
      const rows = await host.all<{
        id: string
        room_id: string
        change_id: string | null
        duck_id: string
        why: string
        queue: string
        hook: string
        status: string
        tokens: number
        cost_usd: number
        timings: string
        at: number
      }>(
        "SELECT id, room_id, change_id, duck_id, why, queue, hook, status, tokens, cost_usd, timings, at " +
          "FROM reaction WHERE room_id = ? ORDER BY at DESC, id DESC LIMIT ?",
        roomId,
        limit ?? LIST_LIMIT,
      )
      return rows.map((row) => ({
        id: row.id,
        roomId: row.room_id,
        ...(row.change_id === null ? {} : { changeId: row.change_id }),
        duckId: row.duck_id,
        why: row.why,
        queue: row.queue as QueueState,
        hook: JSON.parse(row.hook) as { drop: boolean; wake: string[] },
        status: row.status as TurnOutcome["status"] | "dropped",
        tokens: row.tokens,
        costUsd: row.cost_usd,
        timings: JSON.parse(row.timings) as Record<string, number>,
        at: row.at,
      }))
    },

    async prune() {
      const cutoff = now() - REACTION_RECORD_TTL_DAYS * 24 * 60 * 60 * 1000
      const gone = await host.all<{ id: string }>(
        "DELETE FROM reaction WHERE at < ? RETURNING id",
        cutoff,
      )
      return gone.length
    },
  }
}

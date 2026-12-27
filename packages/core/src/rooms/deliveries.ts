import { randomUUID } from "node:crypto"

import {
  type Delivery,
  type DeliveryDecision,
  DeliverySchema,
  type HostDatabase,
  REACTION_RECORD_TTL_DAYS,
} from "@duck/contracts"

/**
 * The delivery store (§4, §8): one row per event handed to one duck, written when the duck is
 * chosen and updated as its turn starts and ends. It answers "why did this duck answer and that one
 * not", and it is what a restart reads to find the turns that had not started.
 *
 * A table, not a document: nothing renders it and no client patch carries it, and §12 gives the
 * core host tables for exactly this. Ended rows age out after the design's window, pruned when the
 * core opens; a row that has not ended is never pruned.
 */

/** What the caller knows when a duck is chosen; the store adds the id, the state and the time. */
export type NewDelivery = Omit<Delivery, "id" | "state" | "tokens" | "costUsd" | "timings" | "at" | "hook" | "decision">

/** How a turn ended, as the row keeps it. */
export type DeliveryEnd = Pick<Delivery, "state" | "tokens" | "costUsd" | "timings"> & {
  hook?: Delivery["hook"]
}

export interface DeliveryStore {
  /** Writes the row, `queued`, before anything runs. */
  enqueue(delivery: NewDelivery): Promise<Delivery>
  /** The turn began: `queued` becomes `running`. A row that already ended is left as it is. */
  start(id: string): Promise<void>
  /** Keeps what a quick check found during the delivery's turn. */
  explain(id: string, decision: DeliveryDecision): Promise<void>
  /** The turn ended, or was never run: the row takes its final state. */
  settle(id: string, end: DeliveryEnd): Promise<void>
  /** One room's deliveries, newest first. */
  list(roomId: string, limit?: number): Promise<Delivery[]>
  /** Every delivery that has not ended, oldest first: what is still to do. */
  open(): Promise<Delivery[]>
  remove(roomId: string): Promise<void>
  /** Drops ended rows older than the design's window; returns how many went (§8). */
  prune(): Promise<number>
}

export interface DeliveryStoreOptions {
  host: HostDatabase
  now?: () => number
}

/** How many deliveries a listing returns unless the caller asks for another number. */
const LIST_LIMIT = 50

const COLUMNS =
  "id, room_id, duck_id, event_kind, event_id, cause, caused_by, why, lane, resumable, state, queue, hook, tokens, cost_usd, timings, at"
/** A listing reads each row with the decision kept beside it. */
const READ = `SELECT ${COLUMNS}, (SELECT body FROM delivery_decision WHERE delivery_id = delivery.id) AS decision FROM delivery`

interface Row {
  id: string
  room_id: string
  duck_id: string
  event_kind: string
  event_id: string
  cause: string
  caused_by: string | null
  why: string
  lane: string
  resumable: number
  state: string
  queue: string
  hook: string | null
  tokens: number
  cost_usd: number
  timings: string
  at: number
  decision?: string | null
}

function delivery(row: Row): Delivery {
  return DeliverySchema.parse({
    id: row.id,
    roomId: row.room_id,
    duckId: row.duck_id,
    event: { kind: row.event_kind, id: row.event_id },
    cause: row.cause,
    ...(row.caused_by === null ? {} : { causedBy: row.caused_by }),
    why: row.why,
    lane: row.lane,
    resumable: row.resumable === 1,
    state: row.state,
    queue: row.queue,
    ...(row.hook === null ? {} : { hook: JSON.parse(row.hook) }),
    ...(row.decision ? { decision: JSON.parse(row.decision) } : {}),
    tokens: row.tokens,
    costUsd: row.cost_usd,
    timings: JSON.parse(row.timings),
    at: row.at,
  })
}

export function openDeliveryStore(options: DeliveryStoreOptions): DeliveryStore {
  const { host } = options
  const now = options.now ?? Date.now

  return {
    async enqueue(input) {
      const made = DeliverySchema.parse({
        ...input, id: randomUUID(), state: "queued", tokens: 0, costUsd: 0, timings: {}, at: now(),
      })
      await host.run(
        `INSERT INTO delivery (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        made.id, made.roomId, made.duckId, made.event.kind, made.event.id, made.cause,
        made.causedBy ?? null, made.why, made.lane, made.resumable ? 1 : 0, made.state, made.queue, null,
        made.tokens, made.costUsd, JSON.stringify(made.timings), made.at,
      )
      return made
    },

    async start(id) {
      await host.run("UPDATE delivery SET state = 'running' WHERE id = ? AND state = 'queued'", id)
    },

    async explain(id, decision) {
      await host.run(
        "INSERT INTO delivery_decision (delivery_id, body) VALUES (?, ?) " +
          "ON CONFLICT(delivery_id) DO UPDATE SET body = excluded.body",
        id, JSON.stringify(decision),
      )
    },

    async settle(id, end) {
      await host.run(
        "UPDATE delivery SET state = ?, hook = ?, tokens = ?, cost_usd = ?, timings = ? WHERE id = ?",
        end.state, end.hook === undefined ? null : JSON.stringify(end.hook),
        end.tokens, end.costUsd, JSON.stringify(end.timings), id,
      )
    },

    async list(roomId, limit) {
      const rows = await host.all<Row>(
        `${READ} WHERE room_id = ? ORDER BY at DESC, rowid DESC LIMIT ?`,
        roomId, limit ?? LIST_LIMIT,
      )
      return rows.map(delivery)
    },

    async open() {
      const rows = await host.all<Row>(
        `${READ} WHERE state IN ('queued', 'running') ORDER BY at, rowid`,
      )
      return rows.map(delivery)
    },

    async remove(roomId) {
      await host.run(
        "DELETE FROM delivery_decision WHERE delivery_id IN (SELECT id FROM delivery WHERE room_id = ?)", roomId,
      )
      await host.run("DELETE FROM delivery WHERE room_id = ?", roomId)
    },

    async prune() {
      const cutoff = now() - REACTION_RECORD_TTL_DAYS * 24 * 60 * 60 * 1000
      const gone = await host.all<{ id: string }>(
        "DELETE FROM delivery WHERE at < ? AND state NOT IN ('queued', 'running') RETURNING id",
        cutoff,
      )
      await host.run("DELETE FROM delivery_decision WHERE delivery_id NOT IN (SELECT id FROM delivery)")
      return gone.length
    },
  }
}

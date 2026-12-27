import {
  StorageRequestError,
  type CommitResult,
  type ConversationId,
  type Cursor,
  type EntryQuery,
  type EntryRecord,
  type Id,
  type Page,
  type ScanOrder,
  type Seq,
  type Storage,
} from "@earendil-works/pi-durable"
import type { HostExecutor } from "@duck/contracts"

import type { Connection } from "./database"
import { persist, Refused } from "./postgres-commit"
import { addressOf, documentAt, lifetime, scopeOf } from "./postgres-documents"

/**
 * JSON parameters bind as text before the cast to keep Bun from encoding the serialized payload twice.
 * A record's global ID and birth sequence never change. Its latest commit (seq) advances even on
 * retirement, so the two indexed maxima suffice to reopen the allocator after a crash. A document's
 * revisions occupy a separate table to keep content off the path for metadata and scan operations.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS pi_record (
    id bigint PRIMARY KEY,
    tag text NOT NULL,
    seq bigint NOT NULL,
    born bigint NOT NULL,
    retired bigint,
    version integer,
    body text NOT NULL,
    selector jsonb NOT NULL
  );
  CREATE INDEX IF NOT EXISTS pi_last_seq ON pi_record (seq);
  CREATE INDEX IF NOT EXISTS pi_by_type ON pi_record (tag, id);
  CREATE INDEX IF NOT EXISTS pi_by_filter ON pi_record USING gin (selector jsonb_path_ops);
  CREATE INDEX IF NOT EXISTS pi_by_conversation ON pi_record (tag, (selector->>'conversationId'), id);
  -- Document keys are arbitrary text and can exceed a B-tree index tuple's size limit.
  CREATE INDEX IF NOT EXISTS pi_by_address ON pi_record USING hash (selector) WHERE tag = 'document';

  CREATE TABLE IF NOT EXISTS pi_revision (
    document_id bigint REFERENCES pi_record(id),
    seq bigint NOT NULL,
    base boolean NOT NULL,
    content text NOT NULL,
    PRIMARY KEY (document_id, seq)
  );
  CREATE INDEX IF NOT EXISTS pi_checkpoint ON pi_revision (document_id, seq) WHERE base;
`

interface Bounds {
  lower: number
  upper: number
  order: ScanOrder
  limit: number
}

function bounds(limit: number, cursor?: Cursor, order?: ScanOrder, fallback: ScanOrder = "ascending"): Bounds {
  if (!Number.isSafeInteger(limit) || limit <= 0) throw new StorageRequestError("Invalid scan limit")
  const direction = cursor ? cursor.order ?? fallback : order ?? fallback
  if ((direction !== "ascending" && direction !== "descending") || (order !== undefined && order !== direction)) {
    throw new StorageRequestError("Invalid scan order or cursor")
  }
  let lower = 0
  let upper = Number.MAX_SAFE_INTEGER
  if (cursor) {
    if (typeof cursor.after !== "number" || !Number.isSafeInteger(cursor.after)) {
      throw new StorageRequestError("Invalid storage cursor")
    }
    if (direction === "ascending") lower = cursor.after + 1
    else upper = cursor.after - 1
  }
  return { lower, upper, order: direction, limit }
}

function page<T extends { id: number }>(items: T[], { order, limit }: Bounds): Page<T, Cursor> {
  if (items.length <= limit) return { items }
  items.length = limit
  return { items, next: { order, after: items[limit - 1]!.id } }
}

type RecordRow = { body: string; seq: Seq }

function decode<T>(row: RecordRow | undefined): T | undefined {
  return row && JSON.parse(row.body)
}

/** Resolve an entire fork chain in one trip. Each ancestor contributes only its visible page. */
async function history(
  tx: HostExecutor, query: EntryQuery, range: Bounds, headsOnly = false,
): Promise<RecordRow[]> {
  const direction = range.order === "ascending" ? "ASC" : "DESC"
  const rows = await tx.all<RecordRow | { body: null }>(
    `WITH RECURSIVE lineage(id, parent, cutoff, upper_id) AS (
       SELECT id, (selector->>'parent')::bigint, (selector->>'cutoff')::bigint, ?::bigint
       FROM pi_record WHERE id = ? AND tag = 'conversation'
       UNION ALL
       SELECT p.id, (p.selector->>'parent')::bigint, (p.selector->>'cutoff')::bigint,
              least(child.upper_id, child.cutoff)
       FROM lineage child JOIN pi_record p ON p.id = child.parent
     )
     SELECT entry.body, entry.seq FROM lineage ancestor
     LEFT JOIN LATERAL (
       SELECT id, body, seq FROM pi_record
       WHERE tag = 'entry' AND selector->>'conversationId' = ancestor.id::text
         AND id BETWEEN ? AND ancestor.upper_id
         ${headsOnly ? "AND selector->>'head' IS NOT NULL" : ""}
       ORDER BY id ${direction} LIMIT ?
     ) entry ON TRUE
     ORDER BY entry.id ${direction} NULLS LAST LIMIT ?`,
    Math.min(query.maxEntryId ?? range.upper, range.upper), query.conversationId,
    Math.max(query.minEntryId ?? range.lower, range.lower), range.limit + 1, range.limit + 1,
  )
  if (!rows.length) throw new StorageRequestError(`Unknown conversation: ${query.conversationId}`)
  return rows.filter((row): row is RecordRow => row.body !== null)
}

export async function postgresRecords(connection: Connection<HostExecutor>): Promise<Storage> {
  const allocators = await connection.transaction(async (tx) => {
    await tx.exec(SCHEMA)
    return tx.get<{ last_id: number; last_seq: number }>(
      "SELECT coalesce(max(id), 1) AS last_id, coalesce(max(seq), 0) AS last_seq FROM pi_record",
    )
  })
  if (!allocators) throw new Error("Pi record counters are missing")
  let { last_id: lastId, last_seq: lastSeq } = allocators
  let closed = false

  function assertOpen() {
    if (closed || connection.invalidated.aborted) throw new Error("Pi PostgreSQL storage is closed")
  }

  async function read<T>(select: (tx: HostExecutor) => Promise<T>) {
    assertOpen()
    return connection.engine(select)
  }

  function one<T>(tag: string, id: number) {
    return read(async (tx) => decode<T>(await tx.get<RecordRow>(
      "SELECT body, seq FROM pi_record WHERE tag = ? AND id = ?", tag, id,
    )))
  }

  function scan<T extends { id: number }>(
    tag: string, filter: object, range: Bounds, [alive, ...args]: [string, ...number[]] = ["TRUE"],
  ) {
    return read(async (tx) => {
      const rows = await tx.all<RecordRow>(
        `SELECT body, seq FROM pi_record WHERE tag = ? AND selector @> ?::text::jsonb
           AND id BETWEEN ? AND ? AND ${alive}
         ORDER BY id ${range.order === "ascending" ? "ASC" : "DESC"} LIMIT ?`,
        tag, JSON.stringify(filter), range.lower, range.upper, ...args, range.limit + 1,
      )
      return page<T>(rows.map((row) => JSON.parse(row.body)), range)
    })
  }

  return {
    async mintId<I extends Id<string>>(): Promise<I> {
      assertOpen()
      if (!Number.isSafeInteger(lastId + 1)) throw new Error("Pi record ID space exhausted")
      return ++lastId as I
    },

    async commit(batches, receive) {
      assertOpen()
      const saved: Seq[] = []
      const result = await connection.engineTransaction(async (tx): Promise<CommitResult> => {
        // A series is ordered. Every batch sees its predecessors and a refusal ends the durable prefix.
        for (const writes of batches) {
          try {
            const seq = (lastSeq + 1) as Seq
            if (!Number.isSafeInteger(seq)) throw new Error("Pi commit sequence exhausted")
            const rows = await persist(tx, writes, seq)
            for (const row of rows) lastId = Math.max(lastId, row.id)
            lastSeq = seq
            saved.push(seq)
          } catch (error) {
            if (!(error instanceof Refused)) throw error
            return { kind: "refused", stored: saved.length, refused: error }
          }
        }
        return { kind: "stored", stored: saved.length }
      })
      saved.forEach((seq, index) => receive(index, seq))
      return result
    },

    conversation: (id) => one("conversation", id),
    task: (id) => one("task", id),
    submission: (id) => one("submission", id),

    scanConversations: async ({ order, ...filter }, limit, cursor) =>
      scan("conversation", filter, bounds(limit, cursor, order)),
    scanTasks: async ({ order, ...filter }, limit, cursor) =>
      scan("task", filter, bounds(limit, cursor, order)),
    scanSubmissions: async ({ order, ...filter }, limit, cursor) =>
      scan("submission", filter, bounds(limit, cursor, order)),
    submissionByRequest: (conversationId, requestId) => read(async (tx) => decode(
      await tx.get<RecordRow>(
        "SELECT body, seq FROM pi_record WHERE tag = 'submission' AND selector @> ?::text::jsonb ORDER BY id DESC LIMIT 1",
        JSON.stringify({ conversationId, requestId }),
      ),
    )),

    entry: (id, other) => read(async (tx) => {
      const row = typeof other === "number"
        ? (await history(tx, { conversationId: id as ConversationId, minEntryId: other, maxEntryId: other }, bounds(1)))[0]
        : await tx.get<RecordRow>("SELECT body, seq FROM pi_record WHERE tag = 'entry' AND id = ?", id)
      return row && { entry: JSON.parse(row.body), commitSeq: row.seq }
    }),

    findLatestHeadMarker: (conversationId, maxEntryId) => read(async (tx) =>
      decode((await history(tx, { conversationId, maxEntryId }, bounds(1, undefined, "descending"), true))[0]),
    ),
    scanEntries: (query, limit, cursor) => read(async (tx) => {
      const range = bounds(limit, cursor, query.order, "descending")
      const rows = await history(tx, query, range)
      return page<EntryRecord>(rows.map((row) => JSON.parse(row.body)), range)
    }),

    document: (id, at) => read((tx) => documentAt(tx, id, at)),
    findDocument: (address, at) => read(async (tx) => {
      const [alive, ...args] = lifetime(at)
      return decode(await tx.get<RecordRow>(
        `SELECT body, seq FROM pi_record WHERE tag = 'document' AND selector = ?::text::jsonb
         AND ${alive} ORDER BY born DESC LIMIT 1`,
        JSON.stringify(addressOf(address)), ...args,
      ))
    }),
    scanDocuments: async ({ scope, kind, at }, limit, cursor) =>
      scan("document", { scope: scopeOf(scope), kind }, bounds(limit, cursor, "ascending"), lifetime(at)),
    async close() {
      closed = true
    },
  }
}

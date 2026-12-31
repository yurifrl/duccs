import {
  StorageRequestError,
  type DocumentContent,
  type DocumentCopySource,
  type DocumentCreate,
  type DocumentId,
  type DocumentRecord,
  type Seq,
  type StorageWrite,
} from "@earendil-works/pi-durable"
import type { HostExecutor } from "@duck/contracts"

import { addressOf, documentAt, latestOnly } from "./postgres-documents"

/** Pi refuses a bad batch while keeping its earlier batches. A database failure aborts the entire series. */
export class Refused extends Error {}

type RecordWrite = Extract<StorageWrite, { value: unknown }>
type Tag = RecordWrite["type"] | "document"

interface Prior {
  id: number
  tag: Tag
  doc: string | null
  version: number | null
}

interface Row {
  id: number
  tag: Tag
  body: string
  selector: object
  retired?: number
  version?: number
  clear?: boolean
  base?: boolean
  content?: string
}

interface Mutation {
  create?: DocumentCreate
  copy?: DocumentCopySource
  content?: DocumentContent
  retire?: boolean
}

/** Keep just the indexed fields in JSONB. The opaque body can include escapes PostgreSQL JSONB rejects. */
function selector(write: RecordWrite) {
  switch (write.type) {
    case "conversation": {
      const { owner, parent } = write.value
      return {
        ownerConversationId: owner?.conversationId, ownerTaskId: owner?.taskId,
        parent: parent?.conversationId, cutoff: parent?.at,
      }
    }
    case "entry": {
      const { conversationId, head } = write.value
      return { conversationId, head }
    }
    case "submission": {
      const { conversationId, status, requestId } = write.value
      return { conversationId, status, requestId }
    }
    case "task": {
      const { conversationId, kind, state, abortRequested, background } = write.value
      return { conversationId, kind, status: state.status, abortRequested, background }
    }
  }
}

/** A commit reads only IDs it touches and addresses it might occupy, never all documents or their contents. */
async function priorRecords(tx: HostExecutor, writes: readonly StorageWrite[]) {
  const ids = new Set<number>()
  const addresses: ReturnType<typeof addressOf>[] = []
  for (const write of writes) {
    if ("record" in write) addresses.push(addressOf(write.record))
    ids.add("value" in write ? write.value.id : "record" in write ? write.record.id : write.id)
  }
  const rows = await tx.all<Prior>(
    `SELECT id, tag, version, CASE WHEN tag = 'document' THEN body END AS doc
     FROM pi_record WHERE id = ANY(ARRAY(SELECT value::bigint FROM json_array_elements_text(?::text::json)))
     OR (tag = 'document' AND retired IS NULL
       AND selector = ANY(ARRAY(SELECT value FROM jsonb_array_elements(?::text::jsonb))))`,
    JSON.stringify([...ids]), JSON.stringify(addresses),
  )
  const current = new Set<string>()
  const prior = new Map<number, Prior>()
  for (const row of rows) {
    prior.set(row.id, row)
    if (row.doc) {
      const doc: DocumentRecord = JSON.parse(row.doc)
      if (doc.retiredAt === undefined) current.add(JSON.stringify(addressOf(doc)))
    }
  }
  return { prior, current }
}

async function copy(
  tx: HostExecutor, source: DocumentCopySource, target: DocumentCreate,
): Promise<DocumentContent> {
  const stored = await documentAt(tx, source.id, source.at).catch((error) => {
    if (error instanceof StorageRequestError) throw new Refused(error.message)
    throw error
  })
  const doc = stored?.record
  if (!stored || !doc || doc.scope.kind !== "conversation" || target.scope.kind !== "conversation"
    || doc.kind !== target.kind || doc.key !== target.key || doc.history !== target.history || doc.fork !== target.fork) {
    throw new Refused(`Invalid document copy source ${source.id}`)
  }
  return { kind: "base", value: stored.value, version: stored.version }
}

async function prepare(tx: HostExecutor, writes: readonly StorageWrite[], seq: Seq): Promise<Row[]> {
  const { prior, current } = await priorRecords(tx, writes)
  const records = new Map<number, Row>()
  const actions = new Map<DocumentId, Mutation>()

  for (const write of writes) {
    if ("value" in write) {
      const id = write.value.id
      const existing = records.get(id) ?? prior.get(id)
      if (existing && (existing.tag !== write.type || write.type === "conversation" || write.type === "entry")) {
        throw new Refused(`ID ${id} already belongs to ${existing.tag}`)
      }
      records.set(id, { id, tag: write.type, body: JSON.stringify(write.value), selector: selector(write) })
      continue
    }
    const id = "record" in write ? write.record.id : write.id
    const action = actions.get(id) ?? {}
    actions.set(id, action)
    if (write.type === "document.retire") {
      if (action.retire) throw new Refused(`Duplicate retirement of document ${id}`)
      action.retire = true
    } else {
      if (action.content || action.copy) throw new Refused(`Multiple writes to document ${id}`)
      if ("record" in write) action.create = write.record
      if ("source" in write) action.copy = write.source
      else action.content = write.content
    }
  }

  // An incarnation may be retired and its address reoccupied in either order in one batch.
  for (const [id, action] of actions) {
    const row = prior.get(id)
    if (row?.doc && action.retire) current.delete(JSON.stringify(addressOf(JSON.parse(row.doc))))
  }
  const documents = await Promise.all(Array.from(actions, async ([id, action]): Promise<Row> => {
    const previous = prior.get(id)
    if (records.has(id) || (previous && action.create)) throw new Refused(`ID ${id} is taken`)
    const existing: DocumentRecord | undefined = previous?.doc ? JSON.parse(previous.doc) : undefined
    if (existing?.retiredAt !== undefined) throw new Refused(`Document ${id} is retired`)
    const record = action.create ? { ...action.create, createdAt: seq } : existing
    if (!record) throw new Refused(`Unknown document ${id}`)

    const selector = addressOf(record)
    if (action.create && !action.retire) {
      const address = JSON.stringify(selector)
      if (current.has(address)) throw new Refused("Document address is already occupied")
      current.add(address)
    }

    let content = action.content
    if (action.copy && action.create) {
      if (actions.has(action.copy.id)) throw new Refused("Copy source changed within its own batch")
      content = await copy(tx, action.copy, action.create)
    }
    if (content?.kind === "delta" && content.version !== previous?.version) {
      throw new Refused(`Document ${id} requires a matching checkpoint before a delta`)
    }
    const retired = action.retire ? seq : undefined
    const clear = latestOnly(record) && (!!retired || content?.kind === "base")
    return {
      id, tag: "document", selector, retired, clear,
      body: JSON.stringify({ ...record, retiredAt: retired }),
      version: content?.version ?? previous?.version ?? undefined,
      base: content?.kind === "base",
      content: clear && retired ? undefined : JSON.stringify(content),
    }
  }))
  return [...records.values(), ...documents]
}

/** Persist one validated batch with one round trip regardless of its number of records. */
export async function persist(tx: HostExecutor, writes: readonly StorageWrite[], seq: Seq) {
  const rows = await prepare(tx, writes, seq)
  await tx.run(
    `WITH staged AS (
       SELECT *, ?::bigint AS seq FROM json_to_recordset(?::text::json) AS item(
         id bigint, tag text, body text, selector jsonb, retired bigint, version integer,
         clear boolean, base boolean, content text
       )
     ), saved AS (
       INSERT INTO pi_record(id, tag, seq, born, retired, version, body, selector)
       SELECT id, tag, seq, seq, retired, version, body, selector FROM staged
       ON CONFLICT(id) DO UPDATE SET seq = excluded.seq, retired = excluded.retired,
         version = excluded.version, body = excluded.body, selector = excluded.selector
       RETURNING id
     ), cleared AS (
       DELETE FROM pi_revision USING staged WHERE document_id = staged.id AND staged.clear
     )
     INSERT INTO pi_revision(document_id, seq, base, content)
     SELECT id, seq, base, content FROM staged JOIN saved USING (id) WHERE content IS NOT NULL`,
    seq, JSON.stringify(rows),
  )
  return rows
}

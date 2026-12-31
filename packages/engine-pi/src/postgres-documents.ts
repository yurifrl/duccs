import { apply } from "@earendil-works/chord/delta"
import {
  StorageRequestError,
  type DocumentAddress,
  type DocumentContent,
  type DocumentId,
  type DocumentPoint,
  type DocumentRecord,
  type StoredDocument,
} from "@earendil-works/pi-durable"
import type { HostExecutor } from "@duck/contracts"

export function scopeOf(scope: DocumentAddress["scope"]) {
  switch (scope.kind) {
    case "session": return "session"
    case "conversation": return `conversation:${scope.conversationId}`
    case "task": return `task:${scope.taskId}`
  }
}

export function addressOf(doc: DocumentAddress) {
  return { scope: scopeOf(doc.scope), kind: doc.kind, key: doc.key ?? "" }
}

/** Session and task documents keep only their current checkpoint and its following deltas. */
export function latestOnly(record: DocumentRecord) {
  return record.history !== "rewindable"
}

export function lifetime(at: DocumentPoint): [string, ...number[]] {
  return at === "current"
    ? ["retired IS NULL"]
    : ["born <= ? AND (retired IS NULL OR retired > ?)", at, at]
}

/** Read from the newest checkpoint at the requested point, bounded by Pi's checkpoint policy. */
export async function documentAt(
  tx: HostExecutor, id: DocumentId, at: DocumentPoint,
): Promise<StoredDocument | undefined> {
  const found = await tx.get<{ body: string }>(
    "SELECT body FROM pi_record WHERE id = ? AND tag = 'document'", id,
  )
  if (!found) return
  const record: DocumentRecord = JSON.parse(found.body)
  if (at !== "current" && latestOnly(record)) {
    throw new StorageRequestError(`Document ${id} does not retain historical content`)
  }
  const end = at === "current" ? Number.MAX_SAFE_INTEGER : at
  if (record.createdAt > end || (record.retiredAt !== undefined && record.retiredAt <= end)) return

  const rows = await tx.all<{ content: string }>(
    `SELECT content FROM pi_revision WHERE document_id = ? AND seq BETWEEN (
       SELECT seq FROM pi_revision WHERE document_id = ? AND base AND seq <= ? ORDER BY seq DESC LIMIT 1
     ) AND ? ORDER BY seq`,
    id, id, end, end,
  )
  const first = rows[0]
  const base: DocumentContent | undefined = first && JSON.parse(first.content)
  if (base?.kind !== "base") throw new Error(`Document ${id} is missing its checkpoint`)
  let value = base.value
  for (let i = 1; i < rows.length; i++) {
    const delta: DocumentContent = JSON.parse(rows[i]!.content)
    if (delta.kind !== "delta" || delta.version !== base.version) {
      throw new Error(`Document ${id} has a delta without its matching checkpoint`)
    }
    value = apply(value, delta.ops)
  }
  return { record, value, version: base.version, deltasSinceBase: rows.length - 1 }
}

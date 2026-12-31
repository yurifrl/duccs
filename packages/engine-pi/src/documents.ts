import type { Context } from "@earendil-works/chord/context"
import type { JsonValue } from "@earendil-works/chord/json"
import { defineDocFamily } from "@earendil-works/pi-durable"
import type {
  Cursor,
  DocumentReader,
  SessionDocFamilyToken,
  Storage,
  Tx,
} from "@earendil-works/pi-durable"
import type { DocumentKind, DocumentRetire, DocumentWrite, StoredDocument } from "@duck/contracts"

/**
 * One stored document: the caller's opaque body and the revision it was written at (§12). The revision is the engine's
 * own counter, so a caller can tell two writes of the same body apart without a storage version.
 */
export type StoredEngineDocument = {
  readonly body: JsonValue
  readonly rev: number
}

/**
 * The link from a core conversation id to the engine conversation that holds its transcript (§5). The engine mints its
 * own conversation ids, so this row is what makes a duck's history survive a restart.
 */
export type ConversationLink = {
  readonly engine: number
}

const families = new Map<DocumentKind, SessionDocFamilyToken<StoredEngineDocument, JsonValue>>()

/** Retires the documents a commit names; a missing document is already retired and left alone (§12). */
export async function retireDocuments(tx: Tx, retires: readonly DocumentRetire[]): Promise<void> {
  const last = new Map<string, DocumentRetire>()
  for (const retire of retires) last.set(`${retire.kind}\u0000${retire.id}`, retire)
  for (const retire of last.values()) await tx.retireDoc(family(retire.kind), retire.id)
}

/**
 * The engine document family of one kind (§12): one session-scoped member per document id, the whole body checkpointed
 * on every commit because a body is small and a reader always wants all of it.
 */
export function family(kind: DocumentKind): SessionDocFamilyToken<StoredEngineDocument, JsonValue> {
  const known = families.get(kind)
  if (known !== undefined) return known
  const declared = defineDocFamily<StoredEngineDocument, JsonValue>({
    kind: `duck.${kind}`,
    version: 1,
    scope: "session",
    family: true,
    initial: (seed) => ({ body: seed, rev: 0 }),
    checkpointWhen: () => true,
  })
  families.set(kind, declared)
  return declared
}

/** The conversation-link family (§5). */
export const conversationLinks = defineDocFamily<ConversationLink, JsonValue>({
  kind: "duck.conversation",
  version: 1,
  scope: "session",
  family: true,
  initial: () => ({ engine: 0 }),
  checkpointWhen: () => true,
})

/** A body as JSON, which is what every document, entry and signal in the engine must be (§12). */
export function asJson(value: unknown): JsonValue {
  const text = JSON.stringify(value)
  if (text === undefined) throw new TypeError("a document body must be JSON")
  return JSON.parse(text) as JsonValue
}

/** Write every document of one commit, the last write of a document winning (§5, §12). */
export async function writeDocuments(tx: Tx, writes: readonly DocumentWrite[]): Promise<void> {
  const last = new Map<string, DocumentWrite>()
  for (const write of writes) last.set(`${write.kind}\u0000${write.id}`, write)
  for (const write of last.values()) {
    const draft = await tx.doc(family(write.kind), write.id, null)
    draft.body = asJson(write.body)
    draft.rev = draft.rev + 1
  }
}

/** Read one document, or `undefined` when the core never wrote it (§12). */
export async function readDocument(
  reader: DocumentReader,
  kind: DocumentKind,
  id: string,
  context: Context,
): Promise<StoredDocument | undefined> {
  const stored = await reader.snapshot(family(kind), id, context)
  if (stored === undefined) return undefined
  return { kind, id, version: stored.rev, body: stored.body }
}

/**
 * The engine conversation a core conversation id is linked to, or `undefined` before its first turn (§5). The row is
 * written with the core's id, so a restart finds the same transcript instead of starting an empty one.
 */
export async function readConversationLink(
  reader: DocumentReader,
  conversationId: string,
  context: Context,
): Promise<number | undefined> {
  const link = await reader.snapshot(conversationLinks, conversationId, context)
  return link?.engine
}

/** List the live documents of one kind, oldest id first, with the cursor of the next page (§12). */
export async function listDocuments(
  storage: Storage,
  reader: DocumentReader,
  kind: DocumentKind,
  limit: number,
  cursor: Cursor | undefined,
  context: Context,
): Promise<{ items: StoredDocument[]; cursor?: Cursor }> {
  const page = await storage.scanDocuments(
    { scope: { kind: "session" }, at: "current", kind: `duck.${kind}` },
    limit,
    cursor,
    context,
  )
  const items: StoredDocument[] = []
  for (const record of page.items) {
    if (record.key === undefined) continue
    const document = await readDocument(reader, kind, record.key, context)
    if (document !== undefined) items.push(document)
  }
  return page.next === undefined ? { items } : { items, cursor: page.next }
}

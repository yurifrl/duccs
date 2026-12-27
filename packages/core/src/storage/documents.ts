import {
  checkVersion,
  type CommitUnit,
  type DocumentEnvelope,
  DocumentEnvelopeSchema,
  type DocumentKind,
  DocumentKindSchema,
  type DocumentRetire,
  DocumentRetireSchema,
  type DocumentWrite,
  DocumentWriteSchema,
  type Engine,
  type DocumentCursor,
  type StoredDocument,
  documentBodySchema,
} from "@duck/contracts"

import type { Logger } from "../log"
import { createWriteOrder } from "./write-order"

/**
 * The versioned documents the core writes (§12), as the engine port sees them:
 * every read is the engine's current body, and every write is one commit, so a
 * document, its room-log segment and a transcript entry land together.
 *
 * The store assigns nothing itself: the engine's revision counter is the
 * version a client compares, which is what makes two writes of one body
 * distinguishable.
 */

/** How many documents one page of a listing asks for. */
const PAGE = 200

/**
 * The conversation room-level documents commit under. A room has no
 * conversation of its own — one exists per duck per room — so the core admits
 * its own documents under this fixed id.
 */
const CORE_CONVERSATION = "duck-core"

export type DocumentCommit = Omit<CommitUnit, "conversation"> & { conversation?: string }

/** One document's key in the taint map: no kind or id holds a NUL (§12). */
function keyOf(kind: DocumentKind, id: string): string {
  return `${kind}\u0000${id}`
}

export interface DocumentStoreOptions {
  engine: Engine
  log?: Logger
}

type MutationTarget = DocumentRetire & {
  /** Zero means create only. Omit to merge a change into the latest body. */
  expectedVersion?: number
}

type Mutation<T> =
  | { unit?: DocumentCommit; result: T }
  /** Observe assigned versions before the next writer can acquire the same keys. */
  | { unit: DocumentCommit; committed: (changes: readonly DocumentEnvelope[]) => T }

export interface DocumentStore {
  /** One document, or `undefined` when the core never wrote it. */
  read(kind: DocumentKind, id: string): Promise<DocumentEnvelope | undefined>
  /** Every live document of one kind, oldest revision first. */
  list(kind: DocumentKind): Promise<DocumentEnvelope[]>
  /** Reserve all affected documents, read them in target order and apply one commit. */
  mutate<T>(
    targets: readonly MutationTarget[],
    prepare: (current: readonly (DocumentEnvelope | undefined)[]) => Mutation<T> | Promise<Mutation<T>>,
  ): Promise<T>
  /** One commit: the documents it writes come back with their new versions. */
  commit(unit: DocumentCommit): Promise<DocumentEnvelope[]>
  /** Writes documents alone, under the core's own conversation. */
  write(writes: readonly DocumentWrite[], conversation?: string): Promise<DocumentEnvelope[]>
  /** Called with every document a commit changed; returns the unsubscribe. */
  subscribe(listener: (changes: DocumentEnvelope[], retires: DocumentRetire[]) => void): () => void
}

/**
 * A read of a document whose last commit failed (§12). The engine's live view
 * can keep serving the rolled-back body until it is reopened, so the store
 * refuses to hand one out: a later successful commit of the same document
 * proves the view is the committed one again and lifts this.
 */
export class DocumentStoreError extends Error {
  readonly kind: DocumentKind
  readonly id: string

  constructor(kind: DocumentKind, id: string, reason: string) {
    super(`the document ${kind}/${id} is not trustworthy: its last commit failed (${reason})`)
    this.name = "DocumentStoreError"
    this.kind = kind
    this.id = id
  }
}

export function openDocumentStore(options: DocumentStoreOptions): DocumentStore {
  const { engine } = options
  const inTurn = createWriteOrder()
  const listeners = new Set<(changes: DocumentEnvelope[], retires: DocumentRetire[]) => void>()
  /** Documents whose last commit failed, by kind and id, with the reason (§12). */
  const tainted = new Map<string, string>()

  function envelope(stored: StoredDocument): DocumentEnvelope {
    return DocumentEnvelopeSchema.parse({
      kind: stored.kind,
      id: stored.id,
      version: stored.version,
      body: stored.body,
    })
  }

  function notify(changes: DocumentEnvelope[], retires: DocumentRetire[]): void {
    if (changes.length === 0 && retires.length === 0) return
    for (const listener of listeners) {
      try {
        listener(changes, retires)
      } catch (error) {
        options.log?.error("documents", "a change listener threw", {
          error: error instanceof Error ? (error.stack ?? error.message) : String(error),
        })
      }
    }
  }

  function keys(unit: DocumentCommit): string[] {
    return [...(unit.documents ?? []), ...(unit.retires ?? [])].map(({ kind, id }) => keyOf(kind, id))
  }

  function commit(unit: DocumentCommit): Promise<DocumentEnvelope[]> {
    return inTurn(keys(unit), () => persist(unit))
  }

  async function persist(unit: DocumentCommit): Promise<DocumentEnvelope[]> {
    // A body is exactly what its kind's schema says, checked before the commit so a
    // bad write fails here instead of reaching a reader that trusts the shape (§12).
    const writes = (unit.documents ?? []).map((write) => {
      const parsed = DocumentWriteSchema.parse(write)
      documentBodySchema(parsed.kind).parse(parsed.body)
      return parsed
    })
    const retires = (unit.retires ?? []).map((retire) => DocumentRetireSchema.parse(retire))
    try {
      await engine.commit({
        ...unit,
        documents: writes,
        ...(retires.length === 0 ? {} : { retires }),
        conversation: unit.conversation ?? CORE_CONVERSATION,
      })
    } catch (error) {
      // The commit rolled back, so the engine's live view may still answer with
      // the body it held before; nothing reads those documents until a commit of
      // them succeeds again (§12).
      const reason = error instanceof Error ? error.message : String(error)
      for (const write of writes) tainted.set(keyOf(write.kind, write.id), reason)
      options.log?.error("documents", "a commit failed; its documents are not read until rewritten", {
        documents: writes.map((write) => `${write.kind}/${write.id}`),
        error: reason,
      })
      throw error
    }
    for (const write of writes) tainted.delete(keyOf(write.kind, write.id))
    const stored = await Promise.all(writes.map(({ kind, id }) => engine.reader.document(kind, id)))
    const changes = stored.flatMap((doc) => (doc === undefined ? [] : [envelope(doc)]))
    notify(changes, retires)
    return changes
  }

  /** Refuses a document a failed commit left behind (§12). */
  function check(kind: DocumentKind, id: string): void {
    const reason = tainted.get(keyOf(kind, id))
    if (reason !== undefined) throw new DocumentStoreError(kind, id, reason)
  }

  async function read(kind: DocumentKind, id: string): Promise<DocumentEnvelope | undefined> {
    const wanted = DocumentKindSchema.parse(kind)
    check(wanted, id)
    const stored = await engine.reader.document(wanted, id)
    return stored === undefined ? undefined : envelope(stored)
  }

  return {
    read,

    mutate(targets, prepare) {
      const reserved = targets.map(({ kind, id }) => keyOf(kind, id))
      return inTurn(reserved, async () => {
        const current = await Promise.all(targets.map(({ kind, id }) => read(kind, id)))
        for (const [i, { expectedVersion }] of targets.entries()) {
          if (expectedVersion !== undefined) checkVersion(expectedVersion, current[i]?.version ?? 0)
        }
        const mutation = await prepare(current)
        const { unit } = mutation
        if (unit) {
          const held = new Set(reserved)
          if (keys(unit).some((key) => !held.has(key))) {
            throw new Error("A document mutation must reserve every document it changes")
          }
        }
        const changes = unit ? await persist(unit) : []
        return "committed" in mutation ? mutation.committed(changes) : mutation.result
      })
    },

    async list(kind) {
      const wanted = DocumentKindSchema.parse(kind)
      const documents: DocumentEnvelope[] = []
      let cursor: DocumentCursor | undefined
      for (;;) {
        const page = await engine.reader.documents(
          wanted,
          cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
        )
        for (const stored of page.items) {
          check(wanted, stored.id)
          documents.push(envelope(stored))
        }
        if (page.cursor === undefined) break
        cursor = page.cursor
      }
      return documents
    },

    commit,

    write(writes, conversation) {
      return commit({
        documents: writes.map((write) => DocumentWriteSchema.parse(write)),
        ...(conversation === undefined ? {} : { conversation }),
      })
    },

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

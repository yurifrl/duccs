import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context"
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux"
import {
  StorageRequestError,
  type ConversationId,
  type DocumentId,
  type EntryId,
  type Seq,
  type StorageWrite,
} from "@earendil-works/pi-durable"
import type { EngineStorage } from "@duck/contracts"

import { createEngine } from "./adapter"
import { tablesOf } from "./database"
import { openPostgresStorage } from "./postgres"
import { config, parkedCalls, postgresFixture, scripted, words } from "./test-support"

const database = process.env.DUCC_TEST_POSTGRES_URL

test("a deployment cannot silently open SQLite", async () => {
  await expect(openPostgresStorage("sqlite::memory:")).rejects.toThrow("PostgreSQL")
  await expect(openPostgresStorage("postgres:relative.db")).rejects.toThrow("PostgreSQL")
  await expect(postgresFixture("file:relative.db")).rejects.toThrow("PostgreSQL")
})

// Run against a disposable database. Every test owns a new schema and shares no records with other tests.
describe.skipIf(!database)("PostgreSQL storage", () => {
  let fixture: Awaited<ReturnType<typeof postgresFixture>>
  let opened: EngineStorage

  beforeEach(async () => {
    fixture = await postgresFixture(database!)
    opened = await openPostgresStorage(fixture.url)
  })

  afterEach(async () => {
    try {
      await opened?.host.close()
    } finally {
      await fixture?.close()
    }
  })

  test("one owner, native bindings and no reconnect after a lost session", async () => {
    const { host } = opened
    await expect(openPostgresStorage(fixture.url)).rejects.toThrow("Another DUCCS core")
    const at = Date.now()
    expect(await host.get("SELECT '?''?' AS literal, ?::text AS value, /* ? */ ?::bigint AS at", "it's ?", at))
      .toEqual({ literal: "?'?", value: "it's ?", at })
    const engine = await createEngine({ storage: opened, models: scripted().models })
    await engine.commit({ conversation: "test", documents: [{ kind: "room", id: "cached", body: {} }] })
    const backend = await host.get<{ pid: number }>("SELECT pg_backend_pid() AS pid")
    await fixture.admin`SELECT pg_terminate_backend(${backend!.pid}, 3000)`
    await expect(host.get("SELECT 1")).rejects.toBeDefined()
    await expect(tablesOf(opened).storage.mintId()).rejects.toThrow("closed")
    await expect(engine.reader.document("room", "cached")).rejects.toThrow(/closed|closing/)
    await engine.close()
  })

  test("the same transaction owns host writes and Pi commits, including after restart", async () => {
    const { models } = scripted()
    const engine = await createEngine({ storage: opened, models })
    await opened.host.exec("CREATE TABLE note (id TEXT PRIMARY KEY)")
    const write = (id: string, fail = false) => opened.host.transaction(async (tx) => {
      await tx.run("INSERT INTO note(id) VALUES (?)", id)
      await engine.commit({
        conversation: "test", documents: [{ kind: "room", id, body: { id } }],
      })
      if (fail) throw new Error("roll back")
    })
    await write("kept")
    await expect(opened.host.transaction(async () => { throw new Error("host only") })).rejects.toThrow("host only")
    expect((await engine.reader.document("room", "kept"))?.body).toEqual({ id: "kept" })
    await expect(write("lost", true)).rejects.toThrow("roll back")
    await expect(engine.reader.document("room", "lost")).rejects.toThrow(/closed|closing/)
    await expect(engine.commit({ conversation: "test", documents: [] })).rejects.toThrow(/closed|closing/)
    await engine.close()

    opened = await openPostgresStorage(fixture.url)
    const next = await createEngine({ storage: opened, models })
    expect(await opened.host.all("SELECT id FROM note")).toEqual([{ id: "kept" }])
    expect((await next.reader.document("room", "kept"))?.body).toEqual({ id: "kept" })
    expect(await next.reader.document("room", "lost")).toBeUndefined()
    await next.close()
  })

  test("concurrent autosaves keep a single checkpoint per document and page cleanly", async () => {
    const engine = await createEngine({ storage: opened, models: scripted().models })
    const rooms = Array.from({ length: 8 }, (_, i) => "room-" + i)
    await Promise.all(rooms.map(async (id) => {
      // Each edit depends on the preceding edit of this same document.
      for (let i = 0; i < 10; i++) {
        await engine.commit({
          conversation: id, documents: [{ kind: "room", id, body: { i, title: "\0 ? 🦆" } }],
        })
      }
    }))
    const page = await engine.reader.documents("room", { limit: 4 })
    const rest = await engine.reader.documents("room", { limit: 4, cursor: page.cursor })
    const all = [...page.items, ...rest.items]
    expect(all.map((d) => d.id).sort()).toEqual(rooms)
    expect(all.every((d) => d.version === 10)).toBe(true)
    expect(all[0]?.body).toEqual({ i: 9, title: "\0 ? 🦆" })
    expect(await opened.host.get(
      `SELECT count(*) AS n FROM pi_revision rev JOIN pi_record rec ON rec.id = rev.document_id
       WHERE rec.selector->>'kind' = 'duck.room'`,
    )).toEqual({ n: rooms.length })
    await engine.commit({ conversation: "room-0", retires: [{ kind: "room", id: "room-0" }] })
    await engine.close()
    opened = await openPostgresStorage(fixture.url)
    const next = await createEngine({ storage: opened, models: scripted().models })
    expect(await next.reader.document("room", "room-0")).toBeUndefined()
    expect((await next.reader.documents("room")).items.length).toBe(rooms.length - 1)
    await next.close()
  }, 20_000)

  test("a parked turn resumes with the original call and request identity", async () => {
    const before = scripted()
    before.faux.setResponses([
      fauxAssistantMessage(fauxToolCall("echo", { text: "hello" }), { stopReason: "toolUse" }),
    ])
    const engine = await createEngine({ storage: opened, models: before.models })
    await engine.configure("actor", config(before.model))
    await engine.submit("actor", words("go"), "request")
    const [parked] = await parkedCalls(engine, "actor")
    await engine.close()

    const after = scripted()
    after.faux.setResponses([fauxAssistantMessage("done"), fauxAssistantMessage("done")])
    opened = await openPostgresStorage(fixture.url)
    const next = await createEngine({ storage: opened, models: after.models })
    await next.configure("actor", config(after.model))
    await next.resume()
    expect((await next.reader.pending("actor"))[0]?.wait).toEqual(parked?.wait)
    await next.signal(parked!.wait, { output: "restored" })
    await next.reader.idle("actor")
    await next.submit("actor", words("go"), "request")
    await next.reader.idle("actor")
    const entries = await next.reader.entries("actor")
    expect(entries.filter((e) => e.kind === "user")).toHaveLength(1)
    expect(entries.at(-1)?.content).toBe("done")
    expect(entries.some((e) => e.content === "restored")).toBe(true)
    await next.close()
  }, 20_000)

  test("long document keys can be reoccupied and bad scan requests leave storage usable", async () => {
    const pi = tablesOf(opened).storage
    const key = Array.from({ length: 160 }, () => crypto.randomUUID()).join("")
    const address = { kind: "test", key, scope: { kind: "session" } } as const
    const first = await pi.mintId<DocumentId>()
    const next = await pi.mintId<DocumentId>()
    const create = (id: DocumentId): StorageWrite => ({
      type: "document.create", record: { ...address, id },
      content: { kind: "base", version: 1, value: { id } },
    })
    const save = (batch: StorageWrite[]) => pi.commit([batch], () => {}, context)
    expect((await save([create(first)])).kind).toBe("stored")
    expect((await save([create(next)])).kind).toBe("refused")
    expect((await save([create(next), { type: "document.retire", id: first }])).kind).toBe("stored")
    await expect(pi.scanConversations({}, 1, { after: "wrong" }, context)).rejects.toBeInstanceOf(StorageRequestError)
    await expect(pi.scanTasks({}, 0, undefined, context)).rejects.toBeInstanceOf(StorageRequestError)
    await expect(pi.scanSubmissions({ order: "descending" }, 2, { after: 1, order: "ascending" }, context))
      .rejects.toBeInstanceOf(StorageRequestError)
    await expect(pi.scanDocuments({ scope: address.scope, at: "current" }, 1, { after: -0.1 }, context))
      .rejects.toBeInstanceOf(StorageRequestError)
    expect((await pi.findDocument(address, "current", context))?.id).toBe(next)
    expect(await pi.document(first, "current", context)).toBeUndefined()
    expect((await pi.document(next, "current", context))?.value).toEqual({ id: next })
  })

  test("Pi batch refusal preserves its prefix, fork visibility, cursors and rewindable deltas", async () => {
    const pi = tablesOf(opened).storage
    const parent = await pi.mintId<ConversationId>()
    const start = await pi.mintId<EntryId>()
    const cutoff = await pi.mintId<EntryId>()
    const hidden = await pi.mintId<EntryId>()
    const child = await pi.mintId<ConversationId>()
    const own = await pi.mintId<EntryId>()
    const document = await pi.mintId<DocumentId>()
    const copied = await pi.mintId<DocumentId>()
    const entry = (id: EntryId, conversationId: ConversationId): StorageWrite => ({
      type: "entry", value: { id, conversationId, kind: "test", ...(id === start && { head: start }) },
    })
    const record = (id: DocumentId, conversationId: ConversationId) => ({
      id, kind: "test", scope: { kind: "conversation", conversationId }, history: "rewindable", fork: "asOf",
    } as const)
    const receipts: Seq[] = []
    const result = await pi.commit([
      [{ type: "conversation", value: { id: parent } }, entry(start, parent), entry(cutoff, parent),
        { type: "document.create", record: record(document, parent),
          content: { kind: "base", version: 1, value: { text: "hello" } } }],
      [entry(hidden, parent), { type: "document.change", id: document,
        content: { kind: "delta", version: 1, ops: [["a", ["text"], "!"]] } }],
      [{ type: "conversation", value: { id: child, parent: { conversationId: parent, at: cutoff } } },
        entry(own, child)],
      [entry(hidden, child)],
      [{ type: "document.retire", id: document }],
    ], (_, seq) => receipts.push(seq), context)
    expect(result).toMatchObject({ kind: "refused", stored: 3 })
    expect(receipts).toHaveLength(3)
    const first = await pi.scanEntries({ conversationId: child }, 2, undefined, context)
    expect(first.items.map((item) => item.id)).toEqual([own, cutoff])
    const rest = await pi.scanEntries({ conversationId: child }, 2, first.next, context)
    expect(rest.items.map((item) => item.id)).toEqual([start])
    await expect(pi.scanEntries({ conversationId: child, order: "ascending" }, 2, first.next, context))
      .rejects.toBeInstanceOf(StorageRequestError)
    expect(await pi.entry(child, hidden, context)).toBeUndefined()
    expect((await pi.entry(child, cutoff, context))?.commitSeq).toEqual(receipts[0])
    expect((await pi.findLatestHeadMarker(child, undefined, context))?.id).toBe(start)
    expect((await pi.document(document, "current", context))?.value).toEqual({ text: "hello!" })
    await pi.commit([[{
      type: "document.copy", record: record(copied, child), source: { id: document, at: receipts[0]! },
    }]], () => {}, context)
    expect((await pi.document(copied, "current", context))?.value).toEqual({ text: "hello" })
  })
})

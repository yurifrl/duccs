import { describe, expect, test } from "bun:test"

import { duckSpec, scriptedEngine } from "../testing"
import { DocumentStoreError, openDocumentStore } from "./documents"

/** A room body its schema accepts: the store validates a write before it commits (§12). */
const ROOM = { id: "r1", name: "one", duckIds: [], fanOutPerSave: 1 }

/**
 * The store trusts the engine's live view (§12): a document it just committed
 * reads back from the reader. A failed commit is the one case where that view
 * may still hold the rolled-back body, so the store refuses the document until
 * a later commit proves the view is committed again.
 */
describe("document store", () => {
  test("a commit answers with the documents it wrote", async () => {
    const engine = scriptedEngine()
    const store = openDocumentStore({ engine })

    const [written] = await store.write([{ kind: "room", id: "r1", body: ROOM }])

    expect(written).toMatchObject({ kind: "room", id: "r1", version: 1 })
    expect(await store.read("room", "r1")).toMatchObject({ body: ROOM })
  })

  test("a mutation returns the revision from its own commit before a queued edit", async () => {
    const documents = openDocumentStore({ engine: scriptedEngine() })
    const key = { kind: "room" as const, id: ROOM.id }
    const write = () => documents.mutate([key], () => ({
      unit: { documents: [{ ...key, body: ROOM }] },
      committed: ([doc]) => doc?.version,
    }))
    expect(await Promise.all([write(), write()])).toEqual([1, 2])
  })

  test("a write refuses a body its kind's schema rejects", async () => {
    const engine = scriptedEngine()
    const store = openDocumentStore({ engine })

    await expect(
      store.write([{ kind: "room", id: "r1", body: { id: "r1" } }]),
    ).rejects.toThrow()
    expect(await store.read("room", "r1")).toBeUndefined()
  })

  test("a failed commit leaves its documents untrustworthy until they commit again", async () => {
    const engine = scriptedEngine()
    const store = openDocumentStore({ engine })
    const write = { kind: "room" as const, id: "r1", body: ROOM }
    await store.write([write])

    engine.failNextCommit("the transaction was rolled back")
    await expect(store.write([write])).rejects.toThrow("rolled back")

    const refused = store.read("room", "r1")
    await expect(refused).rejects.toBeInstanceOf(DocumentStoreError)
    await expect(refused).rejects.toThrow("room/r1 is not trustworthy")
    // A document the failed commit did not touch is still readable.
    expect(await store.read("room", "other")).toBeUndefined()

    await store.write([write])
    expect(await store.read("room", "r1")).toMatchObject({ body: ROOM })
  })

  test("a listing refuses a kind that holds an untrustworthy document", async () => {
    const engine = scriptedEngine()
    const store = openDocumentStore({ engine })
    const spec = { kind: "duck-spec" as const, id: "quack", body: duckSpec({ id: "quack" }) }
    await store.write([spec])

    engine.failNextCommit()
    await expect(store.write([spec])).rejects.toThrow()

    await expect(store.list("duck-spec")).rejects.toBeInstanceOf(DocumentStoreError)
  })

  test("overlapping writes and retires wait for preparation, independent keys proceed", async () => {
    const store = openDocumentStore({ engine: scriptedEngine() })
    const first = { kind: "room" as const, id: ROOM.id }
    const second = { ...first, id: "other" }
    const entered = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const pending = store.mutate([first, second], async () => {
      entered.resolve()
      await resume.promise
      return { unit: { documents: [{ ...first, body: ROOM }] }, result: "committed" }
    })
    await entered.promise
    const queued = store.mutate([second, first], ([, doc]) => ({ result: doc?.version }))
    const write = store.write([{ ...first, body: { ...ROOM, name: "next" } }])
    const retire = store.commit({ retires: [first] })
    await store.write([{ ...first, id: "free", body: { ...ROOM, id: "free" } }])
    expect(await store.read("room", first.id)).toBeUndefined()
    resume.resolve()
    expect(await pending).toBe("committed")
    expect(await queued).toBe(1)
    expect(await write).toMatchObject([{ version: 2 }])
    await retire
    expect(await store.read("room", first.id)).toBeUndefined()
  })

  test("an unreserved write is rejected and a failed preparation releases the keys", async () => {
    const store = openDocumentStore({ engine: scriptedEngine() })
    const key = { kind: "room" as const, id: ROOM.id }
    await expect(store.mutate([key], () => ({
      unit: { documents: [{ ...key, id: "other", body: ROOM }] },
      result: null,
    }))).rejects.toThrow("reserve")
    expect(await store.list("room")).toHaveLength(0)
    await store.write([{ ...key, body: ROOM }])
    await expect(store.mutate([{ ...key, expectedVersion: 0 }], () => ({ result: null })))
      .rejects.toMatchObject({ code: "stale" })
    expect(await store.read("room", key.id)).toMatchObject({ version: 1 })
  })

  test("retiring a document announces its removal", async () => {
    const store = openDocumentStore({ engine: scriptedEngine() })
    const seen: string[] = []
    store.subscribe((_changes, retires) => seen.push(...retires.map(({ id }) => id)))
    await store.write([{ kind: "room", id: "r1", body: ROOM }])
    await store.commit({ retires: [{ kind: "room", id: "r1" }] })
    expect(seen).toEqual(["r1"])
    expect(await store.read("room", "r1")).toBeUndefined()
  })

  test("every commit announces what it changed", async () => {
    const engine = scriptedEngine()
    const store = openDocumentStore({ engine })
    const seen: string[] = []
    store.subscribe((changes) => seen.push(...changes.map((change) => change.id)))

    await store.write([
      { kind: "room", id: "r1", body: ROOM },
      {
        kind: "tab",
        id: "r1-notes",
        body: {
          id: "r1-notes",
          roomId: "r1",
          duckId: "explainer",
          type: "markdown",
          title: "notes",
        },
      },
    ])

    expect(seen).toEqual(["r1", "r1-notes"])
  })
})

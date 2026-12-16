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

import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, test } from "bun:test"
import { REACTION_RECORD_TTL_DAYS } from "@duck/contracts"

import { migrate } from "../storage/migrations"
import { quietLogger, testHost } from "../testing"
import { type NewDelivery, openDeliveryStore } from "./deliveries"

const ROOM = "room_1"
const DAY = 24 * 60 * 60 * 1000

function chosen(overrides: Partial<NewDelivery> = {}): NewDelivery {
  return {
    roomId: ROOM,
    duckId: "loop",
    event: { kind: "message", id: "msg_1" },
    cause: "person",
    why: "it reads every message in the channel",
    lane: "manual",
    resumable: true,
    queue: "idle",
    ...overrides,
  }
}

async function storeAt(file?: string, now?: () => number) {
  const host = testHost(file)
  await migrate({ host, log: quietLogger() })
  return { host, store: openDeliveryStore({ host, ...(now ? { now } : {}) }) }
}

describe("the delivery store", () => {
  test("a delivery is on disk, queued, before its turn starts", async () => {
    const { store } = await storeAt()

    const made = await store.enqueue(chosen())

    expect(made.state).toBe("queued")
    expect(await store.open()).toEqual([made])
    expect(await store.list(ROOM)).toEqual([made])
  })

  test("it runs, then ends with how the turn went, in the same row", async () => {
    const { store } = await storeAt()
    const made = await store.enqueue(chosen())

    await store.start(made.id)
    expect((await store.open())[0]?.state).toBe("running")

    await store.settle(made.id, {
      state: "ok", tokens: 12, costUsd: 0.5, timings: { posted: 9 }, hook: { drop: false, wake: ["quack"] },
    })

    expect(await store.open()).toEqual([])
    expect(await store.list(ROOM)).toEqual([
      { ...made, state: "ok", tokens: 12, costUsd: 0.5, timings: { posted: 9 }, hook: { drop: false, wake: ["quack"] } },
    ])
  })

  test("what a quick check found is kept with the row, and goes with it", async () => {
    const { store } = await storeAt()
    const made = await store.enqueue(chosen({ duckId: "channel" }))

    await store.explain(made.id, { scores: { loop: 0.4 }, certainty: 0.6 })
    await store.explain(made.id, { scores: { loop: 0.9, quack: 0.1 }, certainty: 0.6 })

    const decision = { scores: { loop: 0.9, quack: 0.1 }, certainty: 0.6 }
    expect((await store.list(ROOM))[0]?.decision).toEqual(decision)
    expect((await store.open())[0]?.decision).toEqual(decision)
    await store.remove(ROOM)
    expect(await store.list(ROOM)).toEqual([])
  })

  test("a turn that ended is not started again", async () => {
    const { store } = await storeAt()
    const made = await store.enqueue(chosen())
    await store.settle(made.id, { state: "dropped", tokens: 0, costUsd: 0, timings: {} })

    await store.start(made.id)

    expect((await store.list(ROOM))[0]?.state).toBe("dropped")
  })

  test("deliveries made at the same moment for one message all land, oldest first", async () => {
    const { store } = await storeAt()

    const made = await Promise.all(
      ["one", "two", "three"].map((duckId) => store.enqueue(chosen({ duckId }))),
    )

    expect((await store.open()).map((item) => item.duckId)).toEqual(["one", "two", "three"])
    expect(new Set(made.map((item) => item.id)).size).toBe(3)
  })

  test("a delivery made by another's turn names it", async () => {
    const { store } = await storeAt()
    const first = await store.enqueue(chosen())

    const second = await store.enqueue(chosen({ duckId: "quack", cause: "duck", causedBy: first.id, lane: "routine" }))

    expect((await store.list(ROOM)).find((item) => item.id === second.id)?.causedBy).toBe(first.id)
  })

  test("what had not ended is still there after the file is reopened", async () => {
    const folder = mkdtempSync(join(tmpdir(), "duck-deliveries-"))
    try {
      const file = join(folder, "duck.db")
      const before = await storeAt(file)
      const waiting = await before.store.enqueue(chosen({ duckId: "waiting" }))
      const running = await before.store.enqueue(chosen({ duckId: "running" }))
      const ended = await before.store.enqueue(chosen({ duckId: "ended" }))
      await before.store.start(running.id)
      await before.store.settle(ended.id, { state: "ok", tokens: 0, costUsd: 0, timings: {} })
      await before.host.close()

      const after = await storeAt(file)

      expect((await after.store.open()).map((item) => [item.duckId, item.state])).toEqual([
        ["waiting", "queued"],
        ["running", "running"],
      ])
      expect(waiting.id).not.toBe(running.id)
      await after.host.close()
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  test("only ended rows age out, and a room's rows go with the room", async () => {
    let at = 1_000
    const { store } = await storeAt(undefined, () => at)
    const old = await store.enqueue(chosen({ duckId: "old" }))
    await store.settle(old.id, { state: "ok", tokens: 0, costUsd: 0, timings: {} })
    await store.enqueue(chosen({ duckId: "still-waiting" }))
    await store.enqueue(chosen({ roomId: "room_2", duckId: "elsewhere" }))

    at += (REACTION_RECORD_TTL_DAYS + 1) * DAY

    expect(await store.prune()).toBe(1)
    expect((await store.list(ROOM)).map((item) => item.duckId)).toEqual(["still-waiting"])

    await store.remove(ROOM)
    expect(await store.list(ROOM)).toEqual([])
    expect((await store.open()).map((item) => item.duckId)).toEqual(["elsewhere"])
  })
})

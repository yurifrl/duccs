import { describe, expect, test } from "bun:test"
import type { ChangeRecord, HostDatabase } from "@duck/contracts"

import { createHookBus } from "../hooks/bus"
import { type DocumentStore, openDocumentStore } from "../storage/documents"
import { migrate } from "../storage/migrations"
import { quietLogger, scriptedEngine, testHost } from "../testing"
import { openRoomLog, type RoomLog } from "./log"
import { openWatchStore, type WatchStore } from "./watch"

const ROOM = "room_1"
const DUCK = "watcher"
const PATH = "src/main.go"
const AT = 1_000

/** One settled change, as the watcher plugin hands it to the core (§4 step 5). */
function record(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    id: "change_1",
    roomId: ROOM,
    path: PATH,
    at: AT,
    hash: "h1",
    diff: "+1 −0",
    ...overrides,
  }
}

interface TestStore {
  watch: WatchStore
  roomLog: RoomLog
  documents: DocumentStore
  host: HostDatabase
}

async function store(): Promise<TestStore> {
  const host = testHost()
  await migrate({ host, log: quietLogger() })
  const documents = openDocumentStore({ engine: scriptedEngine() })
  const roomLog = openRoomLog({ documents, now: () => AT })
  const watch = openWatchStore({
    host,
    documents,
    roomLog,
    hooks: createHookBus({ log: quietLogger() }),
    // The app's own data folder, which none of these lists names (§12).
    dataDir: "/Users/you/Library/Application Support/Duck Legion",
    log: quietLogger(),
    fanOut: async () => {},
    tabIds: async () => [],
    now: () => AT,
  })
  return { watch, roomLog, documents, host }
}

describe("the watch store's cards", () => {
  test("an unchanged save drops the running card, so the next change posts one card (§4 step 6)", async () => {
    const { watch, roomLog } = await store()

    const open = await watch.openCard({ roomId: ROOM, duckId: DUCK, path: PATH, at: AT })
    await watch.settleCard({ kind: "unchanged", roomId: ROOM, at: AT + 1, runningCard: open })
    await watch.settleCard({
      kind: "change",
      roomId: ROOM,
      duckId: DUCK,
      at: AT + 2,
      change: record(),
      part: { type: "text", text: "+1 −0" },
    })

    const messages = await roomLog.messages(ROOM)
    expect(messages).toHaveLength(1)
    expect(messages[0]?.parts).toEqual([{ type: "text", text: "+1 −0" }])
  })

  test("a change supersedes the running card in place instead of adding a second card", async () => {
    const { watch, roomLog } = await store()

    const open = await watch.openCard({ roomId: ROOM, duckId: DUCK, path: PATH, at: AT })
    await watch.settleCard({
      kind: "change",
      roomId: ROOM,
      duckId: DUCK,
      at: AT + 1,
      change: record({ at: AT + 1 }),
      part: { type: "text", text: "+2 −0" },
      runningCard: open,
    })

    const messages = await roomLog.messages(ROOM)
    expect(messages).toHaveLength(1)
    expect(messages[0]?.id).toBe(open)
    expect(messages[0]?.parts).toEqual([{ type: "text", text: "+2 −0" }])
  })
})

describe("the watch store's paths", () => {
  test("a list is stored as it was given, with duplicates dropped (§7)", async () => {
    const { watch } = await store()
    await watch.setList({ roomId: ROOM, paths: ["/work/notes/", "/work/notes"] })

    const list = await watch.get(ROOM)
    expect(list.paths).toEqual(["/work/notes"])
    expect((await watch.lists()).map((entry) => entry.watch.paths)).toEqual([["/work/notes"]])
  })

  test("a relative entry is refused with the line the client shows (§7)", async () => {
    const { watch } = await store()

    await expect(watch.setList({ roomId: ROOM, paths: ["src/a.go"] })).rejects.toThrow(
      `give the full path: "src/a.go" is not absolute and does not start with ~/`,
    )
    expect((await watch.get(ROOM)).paths).toEqual([])
  })
})

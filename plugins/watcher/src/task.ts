import { watch as watchFileSystem, type FSWatcher } from "node:fs"

import {
  CATCH_UP_FILES_PER_ROOM,
  type ChangeRecord,
  type CoreServices,
  type RecordedFile,
  type RoomState,
  type RoomWatch,
  type StatePort,
  type TaskDefinition,
} from "@duck/contracts"

import { createDiffer, type Differ } from "./diff-pool"
import { FILES_TAB_TYPE, WATCHER_DUCK_ID } from "./duck"
import { editBlock } from "./edit-card"
import { snapshot, type FileSnapshot } from "./file"
import { createGrouping, type Grouping } from "./group"
import {
  isInternal,
  roomRules,
  roomsMatching,
  scanFiles,
  watchRules,
  type RoomWatchRules,
  type WatchRules,
} from "./match"

/**
 * The durable task of §4. It owns the file-system half of a save: it watches
 * the project folder, groups an editor's burst of events into one save, reads
 * and diffs the bytes off the committing thread, keeps each room's recorded
 * hashes and change cursor, and hands the core a settled card. The core owns
 * the other half — the mark, the running card, the unread set and the
 * `files.changed` fan-out — through `WatchPort`.
 *
 * Two rules shape the state machine. One card per room per save: the same file
 * watched by two rooms settles twice, once per room. And a file whose bytes did
 * not move wakes nothing (§4).
 */

/** How one room's watch sits in memory: its rules, what it remembers, and what it has loaded. */
interface RoomRuntime {
  roomId: string
  watch: RoomWatch
  rules: WatchRules
  files: Map<string, RecordedFile>
  loaded: boolean
}

/** One change catch-up found, before it becomes a card. */
interface DiscoveredChange {
  path: string
  /** Last write, epoch ms; catch-up shows the most recently changed first. */
  at: number
}

const KEY_SEPARATOR = "\u0000"

export function createWatcherTask(): TaskDefinition {
  return { id: "watcher", start: startWatcher }
}

function startWatcher(services: CoreServices, _state: StatePort): () => void {
  const port = services.watch
  const root = port.projectRoot
  const runtime = new Map<string, RoomRuntime>()
  const chains = new Map<string, Promise<void>>()
  const running = new Map<string, Promise<string>>()
  const differ: Differ = createDiffer()
  let compiled: RoomWatchRules[] = []
  let liveWatcher: FSWatcher | undefined
  /** Events seen before the first list sync have no room to go to yet; they wait here. */
  const early: Array<{ path: string; at: number }> = []
  let ready = false
  let closed = false

  const grouping: Grouping = createGrouping({
    open(roomId, path, at) {
      if (closed) return
      const key = groupKey(roomId, path)
      running.set(
        key,
        port.openCard({ roomId, duckId: WATCHER_DUCK_ID, path, at }).catch((error: unknown) => {
          port.report("open card", error)
          return ""
        }),
      )
    },
    settle(roomId, path, at) {
      if (closed) return
      const key = groupKey(roomId, path)
      const card = running.get(key)
      running.delete(key)
      enqueue(roomId, async () => {
        const runningCard = card === undefined ? undefined : await card
        const room = runtime.get(roomId)
        if (!room) return
        await settleOne(room, path, at, runningCard === "" ? undefined : runningCard)
      })
    },
  })

  /** One room's work at a time, so a cursor write never lands out of order. */
  function enqueue(roomId: string, job: () => Promise<void>): void {
    const previous = chains.get(roomId) ?? Promise.resolve()
    const next = previous
      .catch(() => undefined)
      .then(job)
      .catch((error: unknown) => port.report(`room ${roomId}`, error))
    chains.set(roomId, next)
  }

  /** Reads a room's watch, its rules and its recording state; records a baseline the first time. */
  async function ensureRoom(watch: RoomWatch): Promise<RoomRuntime> {
    const existing = runtime.get(watch.roomId)
    if (existing) {
      existing.watch = watch
      existing.rules = watchRules(root, watch.watch.paths)
      return existing
    }
    const room: RoomRuntime = {
      roomId: watch.roomId,
      watch,
      rules: watchRules(root, watch.watch.paths),
      files: new Map(),
      loaded: false,
    }
    runtime.set(room.roomId, room)
    await enqueueAndWait(room.roomId, async () => {
      await load(room)
    })
    return room
  }

  async function enqueueAndWait(roomId: string, job: () => Promise<void>): Promise<void> {
    enqueue(roomId, job)
    await chains.get(roomId)
  }

  /** Loads a room's state; with no cursor this is the watch's first start, so the baseline is silent. */
  async function load(room: RoomRuntime): Promise<void> {
    const state = await port.state(room.roomId)
    room.files = new Map(state.files.map((file) => [file.path, file]))
    room.loaded = true
    if (state.cursor === undefined && state.files.length === 0) {
      await recordBaseline(room)
      return
    }
    await catchUp(room)
  }

  /** The first start of a watch: every matching file is recorded whole, and no card is posted (§4). */
  async function recordBaseline(room: RoomRuntime): Promise<void> {
    const paths = await scanFiles(root, room.rules, Number.POSITIVE_INFINITY)
    const files = new Map<string, RecordedFile>()
    for (const path of paths) {
      const snap = await snapshot(root, path)
      if (snap.exists) files.set(path, recordedFrom(path, snap))
    }
    room.files = files
    await saveState(room)
  }

  /** After a reopen: what moved while the window was closed, most recently changed first (§4). */
  async function catchUp(room: RoomRuntime): Promise<void> {
    const paths = await scanFiles(root, room.rules, Number.POSITIVE_INFINITY)
    const seen = new Set(paths)
    const changed: DiscoveredChange[] = []
    for (const path of paths) {
      const snap = await snapshot(root, path)
      if (!snap.exists) continue
      const before = room.files.get(path)
      if (before === undefined) {
        // A file that appeared while the window was closed is a change too; it is recorded whole.
        changed.push({ path, at: snap.mtimeMs ?? Date.now() })
        continue
      }
      if (before.hash === snap.hash) continue
      changed.push({ path, at: snap.mtimeMs ?? Date.now() })
    }
    for (const [path, before] of room.files) {
      if (seen.has(path)) continue
      if (before.hash === "") continue
      changed.push({ path, at: Date.now() })
    }
    changed.sort((left, right) => right.at - left.at)
    const start = changed.slice(0, CATCH_UP_FILES_PER_ROOM)
    const rest = changed.slice(CATCH_UP_FILES_PER_ROOM)
    if (rest.length > 0) {
      await port.noteDigest({
        roomId: room.roomId,
        at: Date.now(),
        paths: rest.map((change) => change.path),
        total: changed.length,
      })
    }
    for (const change of start) await settleOne(room, change.path, change.at, undefined)
    await saveState(room)
  }

  /** One file's settle: read it, compare with what the room remembers, and hand the core a card. */
  async function settleOne(
    room: RoomRuntime,
    path: string,
    at: number,
    runningCard: string | undefined,
  ): Promise<void> {
    const snap = await snapshot(root, path)
    const before = room.files.get(path)
    if (!snap.exists) {
      if (before === undefined || before.hash === "") {
        await port.settleCard({ kind: "unchanged", roomId: room.roomId, at, runningCard })
        return
      }
      room.files.delete(path)
      const change: ChangeRecord = {
        id: changeId(),
        roomId: room.roomId,
        path,
        at,
        hash: "",
        deleted: true,
      }
      await saveState(room)
      await port.settleCard({
        kind: "change",
        roomId: room.roomId,
        duckId: WATCHER_DUCK_ID,
        at,
        change,
        part: editBlock(change),
        runningCard,
      })
      return
    }
    if (before !== undefined && before.hash === snap.hash) {
      await port.settleCard({ kind: "unchanged", roomId: room.roomId, at, runningCard })
      return
    }
    const change = await record(room, path, at, snap, before)
    await saveState(room)
    await port.settleCard({
      kind: "change",
      roomId: room.roomId,
      duckId: WATCHER_DUCK_ID,
      at,
      change,
      part: editBlock(change),
      runningCard,
    })
  }

  /**
   * Builds the change record and updates what the room remembers. A file with no
   * baseline is recorded whole; one above the cap or not text carries no diff;
   * a binary or oversized file is never diffed (§4, §11).
   */
  async function record(
    room: RoomRuntime,
    path: string,
    at: number,
    snap: FileSnapshot,
    before: RecordedFile | undefined,
  ): Promise<ChangeRecord> {
    const base: Omit<ChangeRecord, "diff" | "tooLarge"> = {
      id: changeId(),
      roomId: room.roomId,
      path,
      at,
      hash: snap.hash,
    }
    room.files.set(path, recordedFrom(path, snap))
    if (snap.tooLarge) return { ...base, tooLarge: true }
    if (snap.binary || snap.content === undefined) return base
    if (before?.content === undefined) {
      return { ...base, diff: (await differ.diff({ path, after: snap.content })).patch }
    }
    return { ...base, diff: (await differ.diff({ path, before: before.content, after: snap.content })).patch }
  }

  /** One room's recording state, as the core stores it. */
  async function saveState(room: RoomRuntime): Promise<void> {
    const files = [...room.files.values()]
    const state: RoomState = {
      cursor: {
        roomId: room.roomId,
        at: Date.now(),
        files: Object.fromEntries(files.map((file) => [file.path, file.hash])),
      },
      files,
    }
    await port.saveState(room.roomId, state)
  }

  /** Reloads every list, compiles it once, and drops rooms that no longer watch anything. */
  async function syncLists(): Promise<void> {
    const lists = await port.lists()
    for (const list of lists) await ensureRoom(list)
    // The files tab appears once a room watches something: there is nothing to show before (§6).
    for (const list of lists) {
      if (list.watch.paths.length === 0) continue
      await services.tabs.open({ roomId: list.roomId, duckId: WATCHER_DUCK_ID, type: FILES_TAB_TYPE })
    }
    const live = new Set(lists.map((list) => list.roomId))
    for (const roomId of [...runtime.keys()]) if (!live.has(roomId)) runtime.delete(roomId)
    compiled = roomRules(lists, root)
  }

  /** One file-system event, narrowed to the rooms whose watch list covers it (§4 steps 1–3). */
  function onEvent(filename: string | Buffer | null): void {
    if (closed || filename === null) return
    const path = toProjectPath(String(filename))
    if (isInternal(path)) return
    const at = Date.now()
    if (!ready) {
      early.push({ path, at })
      return
    }
    for (const roomId of roomsMatching(compiled, path)) grouping.note(roomId, path, at)
  }

  /** Hands the events buffered during the first sync to the rooms their paths now match (§4). */
  function drainEarly(): void {
    ready = true
    for (const { path, at } of early.splice(0)) {
      for (const roomId of roomsMatching(compiled, path)) grouping.note(roomId, path, at)
    }
  }

  function startWatching(): void {
    if (closed) return
    try {
      liveWatcher = watchFileSystem(root, { recursive: true }, (_event, filename) => {
        onEvent(filename)
      })
      liveWatcher.on("error", (error: unknown) => port.report("watch", error))
    } catch (error) {
      port.report("watch: recursive watching is unavailable; catch-up only", error)
    }
  }

  function bootstrap(): void {
    void (async () => {
      // Armed before the baseline: a save that lands while state is read is caught
      // instead of falling between the write and the watch (§4).
      startWatching()
      await syncLists()
      if (closed) return
      drainEarly()
      const unsubscribe = port.onListsChanged(() => {
        void syncLists().catch((error: unknown) => port.report("watch list", error))
      })
      stops.push(unsubscribe)
    })().catch((error: unknown) => port.report("start", error))
  }

  const stops: (() => void)[] = []
  bootstrap()

  return () => {
    if (closed) return
    closed = true
    for (const stop of stops.splice(0)) stop()
    liveWatcher?.close()
    liveWatcher = undefined
    grouping.dispose()
    differ.close()
    runtime.clear()
  }
}

/** The key a group and its running card are tracked by. */
function groupKey(roomId: string, path: string): string {
  return `${roomId}${KEY_SEPARATOR}${path}`
}

/** What the room remembers about a file after reading it: its hash, its size, its text when short enough. */
function recordedFrom(path: string, snap: FileSnapshot): RecordedFile {
  const file: RecordedFile = { path, hash: snap.hash, size: snap.size }
  if (snap.content !== undefined) file.content = snap.content
  return file
}

/** A file-system event's name as the wire names a path: project-relative and `/`-separated. */
function toProjectPath(filename: string): string {
  const slashed = filename.replaceAll("\\", "/")
  return slashed.startsWith("./") ? slashed.slice(2) : slashed
}

/** One record id; the card, the replay and the digest all address a change by it. */
function changeId(): string {
  return crypto.randomUUID()
}


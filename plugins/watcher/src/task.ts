import { type FSWatcher, statSync, watch as watchFileSystem } from "node:fs"
import { dirname, sep } from "node:path"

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
import {
  isFolder,
  isInternal,
  type RoomWatchRules,
  roomRules,
  roomsMatching,
  scanFiles,
  type WatchRules,
  watchRules,
} from "@duck/contracts/watch-paths"

import { createDiffer, type Differ } from "./diff-pool"
import { WATCHER_DUCK_ID } from "./duck"
import { editBlock } from "./edit-card"
import { type FileSnapshot, snapshot } from "./file"
import { createGrouping, type Grouping } from "./group"

/**
 * The durable task of §4. It owns the file-system half of a save: it watches the
 * folders the watch lists name — anywhere on the computer, with no project folder
 * to be relative to — groups an editor's burst of events into one save, reads and
 * diffs the bytes off the committing thread, keeps each room's recorded hashes
 * and change cursor, and hands the core a settled card. The core owns the other
 * half — the mark, the running card, the unread set and the `files.changed`
 * fan-out — through `WatchPort`.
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
  /** The list's entries as the rules were compiled from, so a changed list is noticed. */
  entries: string
  files: Map<string, RecordedFile>
  /**
   * When each remembered file was last written, as of the read that recorded it. Kept in memory
   * only: it tells an event that wrote nothing from a save, before anything is read (§4).
   */
  written: Map<string, number>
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
  const { dataDir } = services.paths
  const runtime = new Map<string, RoomRuntime>()
  const chains = new Map<string, Promise<void>>()
  const running = new Map<string, Promise<string>>()
  const differ: Differ = createDiffer()
  let compiled: RoomWatchRules[] = []
  /** One OS watcher per folder the lists name, and whether it was armed recursively. */
  const watchers = new Map<string, { watcher: FSWatcher; recursive: boolean }>()
  /** Events seen before the first list sync have no room to go to yet; they wait here. */
  const early: Array<{ path: string; at: number }> = []
  /** The lists as last read from the core, so a folder appearing can compile them again (§4). */
  let lists: RoomWatch[] = []
  let ready = false
  let closed = false

  const grouping: Grouping = createGrouping({
    open(roomId, path, at) {
      if (closed) return
      // The card that says "reading the file" is a promise that a change is coming. While a
      // room's baseline is still being taken no event is a change yet, and a file the room
      // does not report never becomes one, so neither opens a card (§4).
      const room = runtime.get(roomId)
      if (room === undefined || !room.loaded || silent(room, path)) return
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
      const entries = watch.watch.paths.join("\n")
      const changed = existing.entries !== entries
      existing.entries = entries
      existing.watch = watch
      existing.rules = watchRules(watch.watch.paths)
      // What an added entry covers was there before the room watched it: it is recorded
      // silently, as the first baseline is, so only a later save is a change (§4).
      if (changed) {
        existing.loaded = false
        await enqueueAndWait(existing.roomId, () => recordBaseline(existing))
      }
      return existing
    }
    const room: RoomRuntime = {
      roomId: watch.roomId,
      watch,
      rules: watchRules(watch.watch.paths),
      entries: watch.watch.paths.join("\n"),
      files: new Map(),
      written: new Map(),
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
    if (state.cursor === undefined && state.files.length === 0) {
      await recordBaseline(room)
      return
    }
    room.loaded = true
    await catchUp(room)
  }

  /**
   * The baseline of a watch, taken when it starts and again when its list changes: every matching
   * file the room does not remember yet is recorded whole, what the list no longer covers is
   * forgotten, and no card is posted (§4). A file already remembered keeps its record, so a save
   * that has not settled yet is still a change.
   */
  /**
   * One path as it is now, or nothing when it cannot be read: a stat that fails for a reason
   * other than the file being gone is reported, and the caller skips the change instead of
   * recording the file as deleted (§4).
   */
  async function readPath(path: string): Promise<FileSnapshot | undefined> {
    try {
      return await snapshot(path)
    } catch (error) {
      port.report(`read ${path}`, error)
      return undefined
    }
  }

  /** The first start of a watch: every matching file is recorded whole, and no card is posted (§4). */
  async function recordBaseline(room: RoomRuntime): Promise<void> {
    const paths = await scanFiles(room.rules, dataDir, Number.POSITIVE_INFINITY)
    const files = new Map<string, RecordedFile>()
    for (const path of paths) {
      const known = room.files.get(path)
      if (known !== undefined) {
        files.set(path, known)
        continue
      }
      const snap = await readPath(path)
      if (snap === undefined || !snap.exists) continue
      files.set(path, recordedFrom(path, snap))
      if (snap.mtimeMs !== undefined) room.written.set(path, snap.mtimeMs)
    }
    room.files = files
    room.loaded = true
    await saveState(room)
  }

  /**
   * Whether a file is one the room keeps quiet about (§4): a file that is not text has no diff
   * to show and nothing a duck can read, so inside a watched folder or glob its saves are
   * remembered and not reported. A file the list names itself is always reported.
   */
  function quiet(room: RoomRuntime, path: string, text: boolean): boolean {
    return !text && !room.watch.watch.paths.includes(path)
  }

  /**
   * Whether an event left the file as the room last read it: the operating system reports a
   * folder's files when a watcher is armed on it, and those are not saves (§4).
   */
  function untouched(room: RoomRuntime, path: string): boolean {
    const written = room.written.get(path)
    if (written === undefined) return false
    try {
      return statSync(path).mtimeMs === written
    } catch {
      return false
    }
  }

  /** Keeps what one read found, and when the file was written as of that read. */
  function remember(room: RoomRuntime, path: string, snap: FileSnapshot): void {
    room.files.set(path, recordedFrom(path, snap))
    if (snap.mtimeMs !== undefined) room.written.set(path, snap.mtimeMs)
  }

  /** `quiet`, from what the room already remembers of the file; an unknown file is not silent. */
  function silent(room: RoomRuntime, path: string): boolean {
    const known = room.files.get(path)
    return known !== undefined && known.hash !== "" && quiet(room, path, known.content !== undefined)
  }

  /** After a reopen: what moved while the window was closed, most recently changed first (§4). */
  async function catchUp(room: RoomRuntime): Promise<void> {
    const paths = await scanFiles(room.rules, dataDir, Number.POSITIVE_INFINITY)
    const seen = new Set(paths)
    const changed: DiscoveredChange[] = []
    for (const path of paths) {
      const snap = await readPath(path)
      if (snap === undefined || !snap.exists) continue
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
    const snap = await readPath(path)
    if (snap === undefined) {
      // The file's state is unknown, so nothing is recorded and nothing wakes: the running card
      // is dropped as unchanged, and the failure is already reported (§4).
      await port.settleCard({ kind: "unchanged", roomId: room.roomId, at, runningCard })
      return
    }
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
      remember(room, path, snap)
      await port.settleCard({ kind: "unchanged", roomId: room.roomId, at, runningCard })
      return
    }
    if (quiet(room, path, snap.content !== undefined)) {
      remember(room, path, snap)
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
    remember(room, path, snap)
    if (snap.tooLarge) return { ...base, tooLarge: true }
    if (snap.binary || snap.content === undefined) return base
    if (before?.content === undefined) {
      return { ...base, diff: (await differ.diff({ path, after: snap.content })).patch }
    }
    return {
      ...base,
      diff: (await differ.diff({ path, before: before.content, after: snap.content })).patch,
    }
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

  /**
   * Reloads every list, arms a watcher on every folder they name, and drops rooms
   * that no longer watch anything. The watchers come first, before a room's state
   * is read: a save that lands during the baseline has a watcher to catch it (§4).
   */
  async function syncLists(): Promise<void> {
    lists = await port.lists()
    compiled = roomRules(lists)
    syncWatchers()
    for (const list of lists) await ensureRoom(list)
    const live = new Set(lists.map((list) => list.roomId))
    for (const roomId of [...runtime.keys()]) if (!live.has(roomId)) runtime.delete(roomId)
  }

  /** The folders the lists name now, each with whether any room wants its subtree (§4). */
  function wantedFolders(): Map<string, boolean> {
    const wanted = new Map<string, boolean>()
    for (const room of compiled) {
      for (const [folder, recursive] of room.rules.folders) {
        wanted.set(folder, (wanted.get(folder) ?? false) || recursive)
      }
    }
    return wanted
  }

  /**
   * Matches the armed watchers to the folders the lists name now: one per folder, and
   * recursive when any room needs a subtree. A folder both rooms name is watched once.
   *
   * A folder that is not on disk yet cannot be armed, so the nearest folder above it is
   * watched instead, recursively: the ancestry then reports the folder's own creation, and
   * `rebuildRules` compiles the list again and arms the folder itself from that. Without
   * this, a list naming a folder that appears later would watch nothing at all.
   */
  function syncWatchers(): void {
    if (closed) return
    const wanted = new Map<string, boolean>()
    for (const [base, recursive] of wantedFolders()) {
      const folder = existingAncestor(base)
      if (folder === undefined) continue
      wanted.set(folder, (wanted.get(folder) ?? false) || recursive || folder !== base)
    }
    for (const [folder, armed] of watchers) {
      if (wanted.get(folder) === armed.recursive) continue
      armed.watcher.close()
      watchers.delete(folder)
    }
    for (const [folder, recursive] of wanted) {
      if (!watchers.has(folder)) arm(folder, recursive)
    }
  }

  /**
   * Compiles the lists again once a folder they named appears (§4): an entry that named a place
   * that was not on disk meant one path, and now means its whole subtree. The folder is watched
   * itself from here, and each room takes what it could not see before (§4).
   *
   * Nothing is closed here: the watcher armed above the folder stays until the next list change,
   * because the event that revealed the folder may be the first of several about the same save.
   */
  function rebuildRules(): void {
    if (!compiled.some((room) => room.rules.needsRebuild())) return
    const meant = new Map([...runtime.values()].map((room) => [room.roomId, room.rules]))
    compiled = roomRules(lists)
    for (const [base, recursive] of wantedFolders()) {
      const folder = existingAncestor(base)
      if (folder !== undefined && folder === base && !watchers.has(base)) arm(base, recursive)
    }
    for (const room of runtime.values()) {
      const rules = meant.get(room.roomId)
      room.rules = watchRules(room.watch.watch.paths)
      enqueue(room.roomId, () => absorb(room, rules))
    }
  }

  /**
   * The files a room can see now and could not before, as `rules` — the entry as it read before
   * the place appeared — decide. What that entry already covered is a file the list named while
   * the folder was still missing, so its first sight is the save that brought it: it changes, with
   * its content as the after. What the entry did not cover sat under a name that meant one path and
   * now means a whole subtree, and is baseline rather than a change (§4).
   */
  async function absorb(room: RoomRuntime, rules: WatchRules | undefined): Promise<void> {
    for (const path of await scanFiles(room.rules, dataDir, Number.POSITIVE_INFINITY)) {
      if (room.files.has(path)) continue
      const covered = rules?.matches(path) ?? true
      if (covered && grouping.pending(room.roomId, path)) continue
      const snap = await readPath(path)
      if (snap === undefined || !snap.exists) continue
      if (covered) await settleOne(room, path, snap.mtimeMs ?? Date.now(), undefined)
      else remember(room, path, snap)
    }
    await saveState(room)
  }

  /**
   * One folder's watcher. `fs.watch` reports a name below the folder it was armed on, so
   * the folder is kept with the watcher and put back in front of every event's name.
   */
  function arm(folder: string, recursive: boolean): void {
    try {
      const watcher = watchFileSystem(folder, { recursive }, (_event, filename) => {
        onEvent(folder, filename)
      })
      watcher.on("error", (error: unknown) => port.report(`watch ${folder}`, error))
      watchers.set(folder, { watcher, recursive })
    } catch (error) {
      // A folder that is not there yet is not a failure: it is watched again the next time
      // the list changes, and catch-up reads it once it exists (§4). Any other reason —
      // recursive watching unsupported on this platform, a denied folder — is reported.
      const code =
        typeof error === "object" && error !== null && "code" in error ? String(error.code) : ""
      if (code !== "ENOENT") port.report(`watch ${folder}`, error)
    }
  }

  /**
   * One event, noted for every room whose watch list covers it (§4 step 7). An event that leaves
   * the file as a room last read it is an armed watcher reporting what was already there, not a
   * save: it opens no group, and the save that follows opens one (§4 step 3).
   */
  function noteEvent(path: string, at: number): void {
    for (const roomId of roomsMatching(compiled, path)) {
      const room = runtime.get(roomId)
      if (room !== undefined && untouched(room, path)) continue
      grouping.note(roomId, path, at)
    }
  }

  /** One file-system event, narrowed to the rooms whose watch list covers it (§4 steps 1–3). */
  function onEvent(folder: string, filename: string | Buffer | null): void {
    if (closed || filename === null) return
    const path = resolveEventPath(folder, String(filename))
    if (isInternal(dataDir, path)) return
    // A folder the lists named before it existed may have just appeared: the lists mean something
    // else now, so they are compiled again and the folder is watched itself (§4).
    rebuildRules()
    // A folder appearing is the mkdir behind a save, never the save: only a file is a change,
    // and a path that is gone still counts, so a missing entry is not filtered out here. A stat
    // that resolves to anything else — a file, or an entry this process may not resolve at all —
    // is not a folder, so the path goes on to be read, where a failed read is reported rather
    // than recorded as a deletion (§4).
    if (isFolder(path)) return
    const at = Date.now()
    if (!ready) {
      early.push({ path, at })
      return
    }
    noteEvent(path, at)
  }

  function drainEarly(): void {
    ready = true
    for (const { path, at } of early.splice(0)) {
      noteEvent(path, at)
    }
  }

  function bootstrap(): void {
    void syncLists()
      .then(() => {
        if (closed) return undefined
        drainEarly()
        stops.push(
          port.onListsChanged(() => {
            void syncLists().catch((error: unknown) => port.report("watch list", error))
          }),
        )
        return undefined
      })
      .catch((error: unknown) => port.report("start", error))
  }

  const stops: (() => void)[] = []
  bootstrap()

  return () => {
    if (closed) return
    closed = true
    for (const stop of stops.splice(0)) stop()
    for (const armed of watchers.values()) armed.watcher.close()
    watchers.clear()
    grouping.dispose()
    differ.close()
    runtime.clear()
  }
}

/**
 * The folder a watcher can arm on for `base`: `base` itself when it is a folder on disk, and
 * otherwise the nearest folder above it. `undefined` only when no folder above it exists,
 * which cannot happen on a mounted file system.
 */
function existingAncestor(base: string): string | undefined {
  let at = base
  for (;;) {
    try {
      if (statSync(at).isDirectory()) return at
    } catch {
      // Not there (or not readable): the folder above it still may be.
    }
    const parent = dirname(at)
    if (parent === at) return undefined
    at = parent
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

/**
 * An event's name as the wire names a path: absolute and `/`-separated. The name is
 * below the folder its watcher was armed on, and a folder of `/` is the one place
 * where joining would otherwise double the separator.
 */
function resolveEventPath(folder: string, filename: string): string {
  const name = filename.replaceAll("\\", "/")
  const joined = folder === "/" ? `/${name}` : `${folder}/${name}`
  return sep === "/" ? joined : joined.split(sep).join("/")
}

/** One record id; the card, the replay and the digest all address a change by it. */
function changeId(): string {
  return crypto.randomUUID()
}

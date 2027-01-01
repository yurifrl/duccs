import { lstat } from "node:fs/promises"
import { dirname } from "node:path"
import {
  type ChannelWorkspace,
  type CardOpen,
  type CardSettle,
  type ChangeCursor,
  ChangeCursorSchema,
  type ChangeRecord,
  type Digest,
  type HostDatabase,
  MAX_TREE_FILES,
  type MessagePart,
  type RecordedFile,
  type RoomState,
  type RoomWatch,
  RoomWatchBodySchema,
  SYSTEM_AUTHOR,
  type WakeEvent,
  type WakeRequest,
  type WatchEntry,
  type WatchList,
  WatchListSchema,
  workspacesIn,
  markedGrant,
  watchForPath,
  workspaceForPath,
  type WatchTree,
} from "@duck/contracts"
import {
  entryFiles,
  entryFolder,
  isFolder,
  isInternal,
  normalizeWatchPath,
  overlapsWorkspace,
  watchEntryKind,
  watchRules,
  workspacePath,
} from "@duck/contracts/watch-paths"
import { CommandRefusedError } from "../client/commands"

import type { HookBus } from "../hooks/bus"
import type { Logger } from "../log"
import type { DocumentStore } from "../storage/documents"
import type { WorkspaceStore } from "../workspaces"
import type { RoomLog } from "./log"

/**
 * The core's half of the watcher (§4, §12): the watch list, the files a watch
 * remembers, the cursor built from them and the running card. The file-system
 * half — seeing saves, grouping them, reading and diffing bytes — is the
 * watcher plugin's, so nothing here reads a watched file.
 *
 * The watch list is a `room-watch` document, so it rides the snapshot and the
 * patches the client already listens for. The files a watch remembers, the mark
 * and the running card are the core's own tables: they are the watcher's memory,
 * not something a client shows.
 *
 * The card is the one message the core writes on the watcher's behalf: it opens
 * as `running` and the settle supersedes it in place, which is how a group of
 * saves stays one card (§4 step 5). The system authors it, since no duck does.
 */

/** How many changes `replay.list` offers a workshop, newest first (§8). */
const CHANGES_LIST_LIMIT = 50

/** One `watch_change` row, as the table keeps it (§4, §12). */
interface ChangeRow {
  id: string
  path: string
  at: number
  hash: string
  diff: string | null
  deleted: number
  too_large: number
}

/** What a running card says before its file has been read and diffed (§4 step 2). */
function runningCard(path: string): MessagePart {
  return {
    type: "data-edit",
    data: { file: path, stat: "", hunks: [], blurb: "reading the file…" },
  }
}

export interface WatchStoreOptions {
  workspaces?: Pick<WorkspaceStore, "list" | "connected">
  host: HostDatabase
  documents: DocumentStore
  roomLog: RoomLog
  hooks: HookBus
  log: Logger
  /** Fires one causality: the change, plus whatever `files.changed` asked for (§4). */
  fanOut: (event: WakeEvent, requests: readonly WakeRequest[]) => Promise<void>
  /** The unread marks a card raises: tab ids, and the chat's own (§4). */
  markIds: (roomId: string) => Promise<readonly string[]>
  /** The app's own data folder, which no watch entry may name (§12). */
  dataDir: string
  now?: () => number
}

export interface WatchStore {
  /** Every room's watch list, in id order, each read from its document (§4, §12). */
  lists(): Promise<RoomWatch[]>
  onListsChanged(listener: () => void): () => void
  /** Stores the list, refusing an entry that is not a full path (§7). */
  setList(list: WatchList): Promise<void>
  /** Remove exactly one legacy entry without replacing any concurrent edits. */
  removeEntry(remaining: WatchList): Promise<void>
  /** One room's watch list; empty when the room never set one (§4). */
  get(roomId: string): Promise<WatchList>
  /** The active legacy entries, connected roots and exact marks, read together. */
  scope(roomId: string): Promise<RoomWatch>
  /** One room's list with what each entry is and holds: what `watch.get` answers (§4, §6). */
  tree(roomId: string): Promise<WatchTree>
  /** The files a room's watch remembers: what a save is diffed against (§4). */
  remove(roomId: string): Promise<void>
  state(roomId: string): Promise<RoomState>
  saveState(roomId: string, state: RoomState): Promise<void>
  openCard(card: CardOpen): Promise<string>
  settleCard(card: CardSettle): Promise<void>
  /**
   * The changes one room settled at or after `at`, oldest first: the batch a
   * window that was closed hands its ducks when it reopens (§4).
   */
  changesSince(roomId: string, at: number): Promise<ChangeRecord[]>
  /** The room's most recent changes, newest first, for the workshop's replay list (§8). */
  changes(roomId: string, limit?: number): Promise<ChangeRecord[]>
  change(id: string): Promise<ChangeRecord | undefined>
  /** Drops change records older than `before`, so the buffer stays the reuse window's (§4). */
  pruneChanges(before: number): Promise<number>
  noteDigest(digest: Digest): Promise<void>
  /** A watcher failure, logged with the context it happened in (§4). */
  report(context: string, error: unknown): void
}

/** The one line a list change posts: what the room now watches (§4). */
function watchingLine(added: readonly string[]): string {
  const named = (path: string) => `${isFolder(path) ? "folder" : "file"} \`${path}\``
  if (added.length === 1) return `Now watching the ${named(added[0] as string)}.`
  return `Now watching ${added.length} more: ${added.map(named).join(", ")}.`
}

/** Every turn, including catch-up and manual replay, honors the current marks and grants. */
export function watchPermissions(scope: RoomWatch, duckId: string) {
  const legacy = watchRules(scope.watch.paths)
  return (path: string) => {
    const grant = markedGrant(scope.workspaces ?? [], path, duckId)
    if (grant !== undefined) return grant
    return legacy.matches(path) ? { context: true, wake: true } : null
  }
}

export function openWatchStore(options: WatchStoreOptions): WatchStore {
  const { documents, host, roomLog, hooks, log, dataDir } = options
  const listeners = new Set<() => void>()

  /**
   * One list as it is stored: absolute paths, no duplicates, and never the app's own data
   * folder. Both refusals are tested on the normalized path, so `~/` and `..` cannot walk
   * one past the check, and the reason reaches whoever set it (§7, §12).
   */
  function storedList(list: WatchList): WatchList {
    const paths: string[] = []
    for (const entry of list.paths) {
      const path = normalizeWatchPath(entry)
      if (path === undefined) {
        throw new CommandRefusedError(
          `give the full path: "${entry}" is not absolute and does not start with ~/`,
        )
      }
      if (isInternal(dataDir, path)) {
        throw new CommandRefusedError(
          `\`${path}\` is inside the app's own data folder, which no watch may name.`,
        )
      }
      paths.push(path)
    }
    return { roomId: list.roomId, paths: [...new Set(paths)] }
  }

  /** One room's list, parsed; a document the core never wrote is an empty list (§12). */
  async function readList(roomId: string): Promise<WatchList> {
    const document = await documents.read("room-watch", roomId)
    if (document === undefined) return WatchListSchema.parse({ roomId, paths: [] })
    return RoomWatchBodySchema.parse(document.body).watch
  }

  /** Records one settled change, so a window that was closed can be told the batch (§4). */
  async function recordChange(change: ChangeRecord): Promise<void> {
    await host.run(
      "INSERT INTO watch_change (id, room_id, at, path, hash, diff, deleted, too_large) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
      change.id,
      change.roomId,
      change.at,
      change.path,
      change.hash,
      change.diff ?? null,
      change.deleted === true ? 1 : 0,
      change.tooLarge === true ? 1 : 0,
    )
  }

  /** The change rows one room has, matching a WHERE tail the caller names (§4). */
  async function rowsFor(
    roomId: string,
    tail: string,
    ...params: (string | number)[]
  ): Promise<ChangeRow[]> {
    return host.all<ChangeRow>(
      "SELECT id, path, at, hash, diff, deleted, too_large FROM watch_change WHERE room_id = ? " +
        `${tail.startsWith("ORDER BY") ? "" : "AND "}${tail}`,
      roomId,
      ...params,
    )
  }

  function toChange(roomId: string, row: ChangeRow): ChangeRecord {
    return {
      id: row.id,
      roomId,
      path: row.path,
      at: row.at,
      hash: row.hash,
      ...(row.diff === null ? {} : { diff: row.diff }),
      ...(row.deleted === 1 ? { deleted: true } : {}),
      ...(row.too_large === 1 ? { tooLarge: true } : {}),
    }
  }

  function bind(watch: WatchList, linked: ChannelWorkspace[]): RoomWatch {
    const { roomId } = watch
    if (!linked.length) return { roomId, watch }
    const paused: string[] = []
    const paths: string[] = []
    for (const path of watch.paths) {
      if (overlapsWorkspace(path, linked)) paused.push(path)
      else paths.push(path)
    }
    return { roomId, watch: { roomId, paths }, workspaces: linked, ...(paused.length ? { paused } : {}) }
  }

  async function scope(roomId: string) {
    const [watch, linked] = await Promise.all([readList(roomId), options.workspaces?.connected(roomId) ?? []])
    return bind(watch, linked)
  }

  /** All rooms use the same scope as the file operations, duck tools and watcher. */
  async function lists(): Promise<RoomWatch[]> {
    const [written, library] = await Promise.all([
      documents.list("room-watch"), options.workspaces?.list() ?? [],
    ])
    const rooms = new Map(written.map((doc) => [doc.id, RoomWatchBodySchema.parse(doc.body).watch]))
    for (const folder of library) {
      for (const { roomId } of folder.channels) {
        if (!rooms.has(roomId)) rooms.set(roomId, { roomId, paths: [] })
      }
    }
    return Array.from(rooms, ([roomId, watch]) => bind(watch, workspacesIn(library, roomId)))
  }

  /**
   * The room's most recent changes, newest first: what a window that was closed catches up on and
   * what the files tab reads a file's last-change time from (§4, §6, §8).
   */
  async function recentChanges(roomId: string, limit = CHANGES_LIST_LIMIT): Promise<ChangeRecord[]> {
    const rows = await rowsFor(roomId, "ORDER BY at DESC, id DESC LIMIT ?", limit)
    return rows.map((row) => toChange(roomId, row))
  }

  /**
   * One room's list with what each entry is and holds (§4, §6): the kind the disk gives it, the
   * files it covers now, and the save this room last recorded in each of them. The files are cut
   * for the client; the count is not, so the tab can say how many more there are.
   */
  async function readTree(roomId: string): Promise<WatchTree> {
    const [{ watch, workspaces = [], paused = [] }, changes] = await Promise.all([
      scope(roomId), recentChanges(roomId),
    ])
    const lastAt = new Map<string, number>()
    for (const change of changes) {
      if (!lastAt.has(change.path)) lastAt.set(change.path, change.at)
    }
    function entry(path: string, covered: string[]): WatchEntry {
      return {
        path,
        kind: watchEntryKind(path),
        folder: entryFolder(path),
        total: covered.length,
        files: covered.slice(0, MAX_TREE_FILES).map((one) => {
          const at = lastAt.get(one)
          return at === undefined ? { path: one } : { path: one, at }
        }),
      }
    }
    const entries = await Promise.all([
      ...watch.paths.map(async (path) => entry(path, await entryFiles(path, dataDir))),
      ...workspaces.flatMap((folder) => folder.watches.map(async ({ path, kind, enabled }) => {
        const checked = await workspacePath(folder, path, dataDir)
        const item = "absolute" in checked ? await lstat(path).catch(() => undefined) : undefined
        const present = kind === "file" ? item?.isFile() : item?.isDirectory()
        const files = enabled && present && kind === "file" ? [{ path, at: lastAt.get(path) }] : []
        return {
          workspaceId: folder.id, path, folder: dirname(path), kind: kind === "dir" ? "folder" : "file",
          total: files.length, files, missing: !present, ...(!enabled && { excluded: true }),
        } satisfies WatchEntry
      })),
      ...paused.map((path) => ({ ...entry(path, []), paused: true })),
    ])
    return { roomId, entries }
  }

  /** Recheck a debounced change against the current subscription, including a disconnect. */
  function delivery(room: RoomWatch, path: string, workspaceRoot?: string) {
    const folder = workspaceForPath(room.workspaces ?? [], path)
    if (workspaceRoot && folder?.root !== workspaceRoot) return
    const mark = folder && watchForPath(folder.watches, path)
    if (folder && !mark?.enabled) return
    return { room, notify: !mark?.quiet }
  }

  return {
    lists,
    scope,
    get: async (roomId) => (await scope(roomId)).watch,
    tree: readTree,

    onListsChanged(listener) {
      listeners.add(listener)
      const unsubscribe = documents.subscribe((changes, retires) => {
        if (changes.some((doc) => doc.kind === "workspaces") || retires.some((doc) => doc.kind === "room-watch")) listener()
      })
      return () => {
        unsubscribe()
        listeners.delete(listener)
      }
    },

    async removeEntry({ roomId, paths }) {
      const key = { kind: "room-watch" as const, id: roomId }
      const keep = new Set(paths)
      await documents.mutate([key], ([current]) => {
        const before = current ? RoomWatchBodySchema.parse(current.body).watch.paths : []
        const remaining = before.filter(path => keep.has(path))
        // New legacy paths grant every duck context and wake permission. Do not
        // let a stale removal restore a path or drop a concurrently added path.
        if (remaining.length !== keep.size || remaining.length !== before.length - 1) {
          throw new CommandRefusedError("Refresh and remove one legacy watch at a time.")
        }
        const body = { roomId, watch: { roomId, paths: remaining } }
        return { unit: { documents: [{ ...key, body }] }, result: null }
      })
      for (const listener of listeners) listener()
    },

    async setList(list) {
      const stored = storedList(list)
      const { watch, workspaces = [], paused = [] } = await scope(stored.roomId)
      const before = new Set([...watch.paths, ...paused])
      const added = stored.paths.filter((path) => !before.has(path))
      if (added.some((path) => overlapsWorkspace(path, workspaces))) {
        throw new CommandRefusedError("Mark individual workspace files in the channel’s Files tab.")
      }
      await documents.write([
        {
          kind: "room-watch",
          id: stored.roomId,
          body: { roomId: stored.roomId, watch: stored },
        },
      ])
      // Adding to the list says so once, in one message, whatever the entry covers (§4): the
      // files already there are a baseline, and none of them is a change to report.
      if (added.length > 0) {
        await roomLog.append({
          roomId: stored.roomId,
          author: SYSTEM_AUTHOR,
          at: (options.now ?? Date.now)(),
          parts: [{ type: "text", text: watchingLine(added) }],
          unreadMarks: [],
        })
      }
      for (const listener of listeners) listener()
    },

    async remove(roomId) {
      await Promise.all(["watch_file", "watch_card", "room_watch", "watch_change"].map((table) =>
        host.run(`DELETE FROM ${table} WHERE room_id = ?`, roomId)))
    },

    state(roomId) {
      return readState(host, roomId)
    },

    async saveState(roomId, state) {
      await host.transaction(async (tx) => {
        await tx.run("DELETE FROM watch_file WHERE room_id = ?", roomId)
        for (const file of state.files) {
          await tx.run(
            "INSERT INTO watch_file (room_id, path, hash, size, content) VALUES (?, ?, ?, ?, ?)",
            roomId,
            file.path,
            file.hash,
            file.size,
            file.content ?? null,
          )
        }
        if (state.cursor !== undefined) {
          await tx.run(
            "INSERT INTO room_watch (room_id, at) VALUES (?, ?) " +
              "ON CONFLICT(room_id) DO UPDATE SET at = excluded.at",
            roomId,
            state.cursor.at,
          )
        }
      })
    },

    async openCard(card) {
      if (!delivery(await scope(card.roomId), card.path, card.workspaceRoot)?.notify) return ""
      const message = await roomLog.append({
        roomId: card.roomId,
        author: SYSTEM_AUTHOR,
        at: card.at,
        parts: [runningCard(card.path)],
        unreadMarks: await options.markIds(card.roomId),
      })
      await host.run(
        "INSERT INTO watch_card (room_id, message_id, path, at) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT(room_id) DO UPDATE SET message_id = excluded.message_id, " +
          "path = excluded.path, at = excluded.at",
        card.roomId,
        message.id,
        card.path,
        card.at,
      )
      return message.id
    },

    async settleCard(card) {
      const unreadMarks = await options.markIds(card.roomId)
      if (card.runningCard === undefined) {
        await host.run("DELETE FROM watch_card WHERE room_id = ?", card.roomId)
      } else {
        await host.run("DELETE FROM watch_card WHERE message_id = ?", card.runningCard)
      }

      if (card.kind === "unchanged") {
        // Nothing moved, so the mark and the running card both go: the card was a
        // placeholder for a save that turned out empty, so it leaves the log rather
        // than lingering with no parts (§4 step 6).
        if (card.runningCard !== undefined) {
          await roomLog.remove({ roomId: card.roomId, messageId: card.runningCard })
        }
        return
      }

      const active = delivery(await scope(card.roomId), card.change.path, card.workspaceRoot)
      if (!active?.notify) {
        if (card.runningCard) await roomLog.remove({ roomId: card.roomId, messageId: card.runningCard })
        if (!active) return
      } else if (card.runningCard === undefined) {
        await roomLog.append({
          roomId: card.roomId,
          author: SYSTEM_AUTHOR,
          at: card.at,
          parts: [card.part],
          unreadMarks,
        })
      } else {
        const updated = await roomLog.update({
          roomId: card.roomId,
          messageId: card.runningCard,
          parts: [card.part],
          unreadMarks,
        })
        if (updated === undefined) {
          log.warn("watch", "the running card left the log; the settle is written fresh", {
            roomId: card.roomId,
            messageId: card.runningCard,
          })
          await roomLog.append({
            roomId: card.roomId,
            author: SYSTEM_AUTHOR,
            at: card.at,
            parts: [card.part],
            unreadMarks,
          })
        }
      }

      await recordChange(card.change)
      const draft = await hooks.emit("files.changed", { change: card.change, rooms: [active.room] })
      await options.fanOut(
        { kind: "file", id: card.change.id, roomId: card.roomId, change: card.change },
        draft.wake ?? [],
      )
    },

    async noteDigest(digest) {
      const room = await scope(digest.roomId)
      const visible = digest.paths.filter((path) => delivery(room, path)?.notify)
      if (!visible.length) return
      const listed = visible.slice(0, 5).join(", ")
      const rest = visible.length - Math.min(visible.length, 5)
      const text = [
        `Catch-up covered ${visible.length} files and reached these first: ${listed}`,
        rest > 0 ? `${rest} more were not read; saving them brings them back.` : "",
      ]
        .filter((line) => line !== "")
        .join("\n")
      await roomLog.append({
        roomId: digest.roomId,
        author: SYSTEM_AUTHOR,
        at: digest.at,
        parts: [{ type: "text", text }],
        unreadMarks: await options.markIds(digest.roomId),
      })
    },
    async changesSince(roomId, at) {
      const rows = await rowsFor(roomId, "at >= ? ORDER BY at, id", at)
      return rows.map((row) => toChange(roomId, row))
    },

    changes: recentChanges,
    async change(id) {
      const [row] = await host.all<ChangeRow & { room_id: string }>(
        "SELECT id, room_id, path, at, hash, diff, deleted, too_large FROM watch_change WHERE id = ?", id,
      )
      return row ? toChange(row.room_id, row) : undefined
    },

    async pruneChanges(before) {
      const rows = await host.all<{ id: string }>(
        "DELETE FROM watch_change WHERE at < ? RETURNING id",
        before,
      )
      return rows.length
    },

    report(context, error) {
      log.error("watch", context, {
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      })
    },
  }
}

/** The files a room's watch remembers, and the cursor built from them (§4). */
async function readState(host: HostDatabase, roomId: string): Promise<RoomState> {
  const rows = await host.all<{
    path: string
    hash: string
    size: number
    content: string | null
  }>("SELECT path, hash, size, content FROM watch_file WHERE room_id = ? ORDER BY path", roomId)
  const files = new Map<string, RecordedFile>()
  for (const row of rows) {
    files.set(row.path, {
      path: row.path,
      hash: row.hash,
      size: row.size,
      ...(row.content === null ? {} : { content: row.content }),
    })
  }
  if (files.size === 0) return { files: [] }

  const mark = await host.get<{ at: number }>("SELECT at FROM room_watch WHERE room_id = ?", roomId)
  const hashes: Record<string, string> = {}
  for (const file of files.values()) hashes[file.path] = file.hash
  const cursor: ChangeCursor = ChangeCursorSchema.parse({
    roomId,
    files: hashes,
    at: mark?.at ?? 0,
  })
  return { cursor, files: [...files.values()] }
}

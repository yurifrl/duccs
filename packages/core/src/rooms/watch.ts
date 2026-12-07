import {
  type CardOpen,
  type CardSettle,
  type ChangeCursor,
  ChangeCursorSchema,
  type ChangeRecord,
  type Digest,
  type HostDatabase,
  type MessagePart,
  type RoomState,
  type RecordedFile,
  RoomWatchBodySchema,
  type RoomWatch,
  type WakeEvent,
  type WakeRequest,
  type WatchList,
  WatchListSchema,
} from "@duck/contracts"
import { normalizeWatchPath } from "@duck/contracts/watch-paths"

import type { HookBus } from "../hooks/bus"
import type { Logger } from "../log"
import type { DocumentStore } from "../storage/documents"
import type { RoomLog } from "./log"

/**
 * The core's half of the watcher (§4, §12): the watch list, the files a watch
 * remembers, the cursor built from them and the running card. The file-system
 * half — seeing saves, grouping them, reading and diffing bytes — is the
 * watcher plugin's, so nothing here reads a project file.
 *
 * The watch list is a `room-watch` document, so it rides the snapshot and the
 * patches the client already listens for. The files a watch remembers, the mark
 * and the running card are the core's own tables: they are the watcher's memory,
 * not something a client shows.
 *
 * The card is the one message the core writes on the watcher's behalf: it opens
 * as `running` and the settle supersedes it in place, which is how a group of
 * saves stays one card (§4 step 5).
 */

/** The author the core's own digest carries: not you, and not a duck (§3, §4). */
const CARD_AUTHOR = "system"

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
  host: HostDatabase
  documents: DocumentStore
  /**
   * The folder the core was started on. A watch-list entry that is still relative is
   * taken from it, so the old form keeps working; nothing else resolves against it (§7).
   */
  projectRoot: string
  roomLog: RoomLog
  hooks: HookBus
  log: Logger
  /** Fires one causality: the change, plus whatever `files.changed` asked for (§4). */
  fanOut: (event: WakeEvent, requests: readonly WakeRequest[]) => Promise<void>
  /** The tabs whose unread mark a card raises (§4). */
  tabIds: (roomId: string) => Promise<readonly string[]>
  now?: () => number
}

export interface WatchStore {
  /** Every room's watch list, in id order, each read from its document (§4, §12). */
  lists(): Promise<RoomWatch[]>
  /**
   * The folder the core was started on: what a relative entry is still taken from (§7),
   * and where plugins that keep the `.rubber-duck` data folder beside the project look.
   */
  readonly projectRoot: string
  onListsChanged(listener: () => void): () => void
  setList(list: WatchList): Promise<void>
  /** One room's watch list; empty when the room never set one (§4). */
  get(roomId: string): Promise<WatchList>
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
  /** Drops change records older than `before`, so the buffer stays the reuse window's (§4). */
  pruneChanges(before: number): Promise<number>
  noteDigest(digest: Digest): Promise<void>
  /** A watcher failure, logged with the context it happened in (§4). */
  report(context: string, error: unknown): void
}

export function openWatchStore(options: WatchStoreOptions): WatchStore {
  const { documents, host, roomLog, hooks, log } = options
  const listeners = new Set<() => void>()

  /**
   * One list as it is now named: absolute paths, no duplicates. An entry that is still
   * relative is taken from the project root, and one the rules refuse is dropped, so
   * every reader below sees the same list whatever version wrote it (§7).
   */
  function absoluteList(list: WatchList): WatchList {
    const paths = list.paths.flatMap((entry) => normalizeWatchPath(options.projectRoot, entry) ?? [])
    return { roomId: list.roomId, paths: [...new Set(paths)] }
  }

  /** One room's list, parsed; a document the core never wrote is an empty list (§12). */
  async function readList(roomId: string): Promise<WatchList> {
    const document = await documents.read("room-watch", roomId)
    if (document === undefined) return WatchListSchema.parse({ roomId, paths: [] })
    return absoluteList(RoomWatchBodySchema.parse(document.body).watch)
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

  /** Every room's list, normalized as it is read: the watcher and a tool see the same paths (§7). */
  async function lists(): Promise<RoomWatch[]> {
    const written = await documents.list("room-watch")
    return written.map((document) => ({
      roomId: document.id,
      watch: absoluteList(RoomWatchBodySchema.parse(document.body).watch),
    }))
  }

  return {
    lists,
    projectRoot: options.projectRoot,
    get: readList,

    onListsChanged(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async setList(list) {
      const normalized = absoluteList(list)
      await documents.write([
        {
          kind: "room-watch",
          id: normalized.roomId,
          body: { roomId: normalized.roomId, watch: normalized },
        },
      ])
      for (const listener of listeners) listener()
    },

    state(roomId) {
      return readState(options.projectRoot, host, roomId)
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
      const message = await roomLog.append({
        roomId: card.roomId,
        author: card.duckId,
        at: card.at,
        parts: [runningCard(card.path)],
        unreadTabs: await options.tabIds(card.roomId),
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
      const unreadTabs = await options.tabIds(card.roomId)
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

      if (card.runningCard === undefined) {
        await roomLog.append({
          roomId: card.roomId,
          author: card.duckId,
          at: card.at,
          parts: [card.part],
          unreadTabs,
        })
      } else {
        const updated = await roomLog.update({
          roomId: card.roomId,
          messageId: card.runningCard,
          parts: [card.part],
          unreadTabs,
        })
        if (updated === undefined) {
          log.warn("watch", "the running card left the log; the settle is written fresh", {
            roomId: card.roomId,
            messageId: card.runningCard,
          })
          await roomLog.append({
            roomId: card.roomId,
            author: card.duckId,
            at: card.at,
            parts: [card.part],
            unreadTabs,
          })
        }
      }

      await recordChange(card.change)
      const roomWatch = await readList(card.roomId)
      const rooms: RoomWatch[] = [{ roomId: card.roomId, watch: roomWatch }]
      const draft = await hooks.emit("files.changed", { change: card.change, rooms })
      await options.fanOut(
        { kind: "file", id: card.change.id, roomId: card.roomId, change: card.change },
        draft.wake ?? [],
      )
    },

    async noteDigest(digest) {
      const listed = digest.paths.slice(0, 5).join(", ")
      const rest = digest.total - Math.min(digest.paths.length, 5)
      const text = [
        `Catch-up covered ${digest.total} files and reached these first: ${listed}`,
        rest > 0 ? `${rest} more were not read; saving them brings them back.` : "",
      ]
        .filter((line) => line !== "")
        .join("\n")
      await roomLog.append({
        roomId: digest.roomId,
        author: CARD_AUTHOR,
        at: digest.at,
        parts: [{ type: "text", text }],
        unreadTabs: await options.tabIds(digest.roomId),
      })
    },
    async changesSince(roomId, at) {
      const rows = await rowsFor(roomId, "at >= ? ORDER BY at, id", at)
      return rows.map((row) => toChange(roomId, row))
    },

    async changes(roomId, limit = CHANGES_LIST_LIMIT) {
      const rows = await rowsFor(roomId, "ORDER BY at DESC, id DESC LIMIT ?", limit)
      return rows.map((row) => toChange(roomId, row))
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
async function readState(
  projectRoot: string,
  host: HostDatabase,
  roomId: string,
): Promise<RoomState> {
  const rows = await host.all<{
    path: string
    hash: string
    size: number
    content: string | null
  }>("SELECT path, hash, size, content FROM watch_file WHERE room_id = ? ORDER BY path", roomId)
  // A row written while paths were project-relative names the same file as an absolute
  // path does, so it is read in the form the wire uses now and the room keeps its
  // baseline: a save it had already recorded does not come back as a change (§7).
  const files = new Map<string, RecordedFile>()
  for (const row of rows) {
    const path = normalizeWatchPath(projectRoot, row.path)
    if (path === undefined || files.has(path)) continue
    files.set(path, {
      path,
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

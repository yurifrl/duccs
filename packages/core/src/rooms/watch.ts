import {
  type CardOpen,
  type CardSettle,
  type ChangeCursor,
  ChangeCursorSchema,
  type Digest,
  type HostDatabase,
  type MessagePart,
  type RoomState,
  type RecordedFile,
  type RoomWatch,
  type WakeEvent,
  type WakeRequest,
  type WatchList,
  WatchListSchema,
} from "@duck/contracts"

import type { HookBus } from "../hooks/bus"
import type { Logger } from "../log"
import type { RoomLog } from "./log"

/**
 * The core's half of the watcher (§4, §12): the watch list, the files a watch
 * remembers, the cursor built from them and the running card. The file-system
 * half — seeing saves, grouping them, reading and diffing bytes — is the
 * watcher plugin's, so nothing here reads a project file.
 *
 * The card is the one message the core writes on the watcher's behalf: it opens
 * as `running` and the settle supersedes it in place, which is how a group of
 * saves stays one card (§4 step 5).
 */

/** The author the core's own cards carry: not you, and not a duck (§4). */
const CARD_AUTHOR = "system"

/** What a running card says before its file has been read and diffed (§4 step 2). */
function runningCard(path: string): MessagePart {
  return {
    type: "data-edit",
    data: { file: path, stat: "", hunks: [], blurb: "reading the file…" },
  }
}

export interface WatchStoreOptions {
  host: HostDatabase
  /** The project folder a watch-list path resolves against (§7). */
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
  /**
   * Every room's watch list, in room order. The port's shape is synchronous, so
   * this reads the cache `refresh` filled; the core refreshes once at start and
   * again whenever a list is written (§4).
   */
  lists(): RoomWatch[]
  /** The project folder a watch-list path resolves against (§7). */
  readonly projectRoot: string
  onListsChanged(listener: () => void): () => void
  setList(list: WatchList): Promise<void>
  /** One room's watch list; empty when the room never set one (§4). */
  get(roomId: string): Promise<WatchList>
  state(roomId: string): Promise<RoomState>
  saveState(roomId: string, state: RoomState): Promise<void>
  openCard(card: CardOpen): Promise<string>
  settleCard(card: CardSettle): Promise<void>
  noteDigest(digest: Digest): Promise<void>
  /** A watcher failure, logged with the context it happened in (§4). */
  report(context: string, error: unknown): void

  /** Reads the tables and replaces the cache `lists()` answers from (§4). */
  refresh(): Promise<RoomWatch[]>
}

export function openWatchStore(options: WatchStoreOptions): WatchStore {
  const { host, roomLog, hooks, log } = options
  const now = options.now ?? Date.now
  const listeners = new Set<() => void>()

  let cached: RoomWatch[] = []

  async function refresh(): Promise<RoomWatch[]> {
    const rows = await host.all<{ room_id: string; paths: string }>(
      "SELECT room_id, paths FROM room_watch ORDER BY room_id",
    )
    cached = rows.map((row) => ({
      roomId: row.room_id,
      watch: WatchListSchema.parse({ roomId: row.room_id, paths: JSON.parse(row.paths) }),
    }))
    return cached
  }

  return {
    lists: () => cached,
    refresh,
    projectRoot: options.projectRoot,

    async get(roomId) {
      const row = await host.get<{ paths: string }>(
        "SELECT paths FROM room_watch WHERE room_id = ?",
        roomId,
      )
      return WatchListSchema.parse({
        roomId,
        paths: row === undefined ? [] : JSON.parse(row.paths),
      })
    },

    onListsChanged(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async setList(list) {
      await host.run(
        "INSERT INTO room_watch (room_id, paths, at) VALUES (?, ?, ?) " +
          "ON CONFLICT(room_id) DO UPDATE SET paths = excluded.paths, at = excluded.at",
        list.roomId,
        JSON.stringify(list.paths),
        now(),
      )
      await refresh()
      for (const listener of listeners) listener()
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
            "INSERT INTO room_watch (room_id, paths, at) VALUES (?, ?, ?) " +
              "ON CONFLICT(room_id) DO UPDATE SET at = excluded.at",
            roomId,
            "[]",
            state.cursor.at,
          )
        }
      })
    },

    async openCard(card) {
      const message = await roomLog.append({
        roomId: card.roomId,
        author: CARD_AUTHOR,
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

      if (card.kind === "unchanged") return

      if (card.runningCard === undefined) {
        await roomLog.append({
          roomId: card.roomId,
          author: CARD_AUTHOR,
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
            author: CARD_AUTHOR,
            at: card.at,
            parts: [card.part],
            unreadTabs,
          })
        }
      }

      const rooms = cached.filter((room) => room.roomId === card.roomId)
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
  const files: RecordedFile[] = rows.map((row) => ({
    path: row.path,
    hash: row.hash,
    size: row.size,
    ...(row.content === null ? {} : { content: row.content }),
  }))
  if (files.length === 0) return { files }

  const mark = await host.get<{ at: number }>("SELECT at FROM room_watch WHERE room_id = ?", roomId)
  const hashes: Record<string, string> = {}
  for (const file of files) hashes[file.path] = file.hash
  const cursor: ChangeCursor = ChangeCursorSchema.parse({
    roomId,
    files: hashes,
    at: mark?.at ?? 0,
  })
  return { cursor, files }
}

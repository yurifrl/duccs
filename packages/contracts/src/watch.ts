import type { MessagePart } from "./message"
import type { ChangeCursor, ChangeRecord, RoomWatch, WatchList } from "./room"

/**
 * The core half of the watcher, as a plugin sees it (§4): the tables §12 gives
 * the core — each room's watch list, the state a watch started with, the change
 * cursor, the running card and the digest — and nothing else. The watcher owns
 * the file-system half: seeing saves, grouping them, reading and diffing bytes.
 */

/**
 * The running card the core writes when a group's first save is seen (§4 step
 * 2). `duckId` is the duck the card's message is authored by: the room decides
 * who a file card speaks for, and the plugin names that duck so the core never
 * invents an author of its own.
 */
export interface CardOpen {
  roomId: string
  duckId: string
  path: string
  /** Epoch ms of the group's first save. */
  at: number
}

/**
 * What a group's settle asks the core to do (§4 steps 5–7). A change supersedes
 * the running card (or, when the group had none — catch-up after a reopen —
 * commits a card of its own, authored by `duckId`) and emits `files.changed`; an
 * unchanged file drops the running card and wakes nothing, because nothing about
 * the file moved.
 */
export type CardSettle =
  | {
      kind: "change"
      roomId: string
      /** The duck the settled card is authored by, when the group opened none (§4 step 5). */
      duckId: string
      at: number
      change: ChangeRecord
      /** The settled `data-edit` card, built from the record (§4 step 5). */
      part: MessagePart
      runningCard?: string
    }
  | { kind: "unchanged"; roomId: string; at: number; runningCard?: string }

/** One watched file as the watch remembers it (§4). */
export interface RecordedFile {
  /** Project-relative, the way a watch list and a change record name it. */
  path: string
  /** sha256 of the bytes, hex. */
  hash: string
  size: number
  /** The bytes when they were text and small enough to keep, so a diff has a before. */
  content?: string
}

/** A room's recording state: the files it remembers, and the cursor built from them. */
export interface RoomState {
  cursor?: ChangeCursor
  files: RecordedFile[]
}

/** One message per room naming what catch-up did not reach (§4). */
export interface Digest {
  roomId: string
  at: number
  paths: string[]
  total: number
}

/**
 * The core's host tables, as the watcher sees them (§12: "watch list, change
 * records, recording state"). Every method is a table operation and nothing
 * else: the plugin never holds the database.
 */
export interface WatchPort {
  /**
   * The folder the core was started on. Watch-list paths are absolute and never resolve
   * against it any more; it stays so plugins that keep the `.rubber-duck` data folder
   * beside the project can find it (§7).
   */
  readonly projectRoot: string
  /** Every room's watch list, in room order; a table read, so it is awaited (§12). */
  lists(): Promise<RoomWatch[]>
  /** Fires when any room's list changed, by `watch.set` or by a watch tool. */
  onListsChanged(listener: () => void): () => void
  /** Writes one room's list, replacing it whole. */
  setList(list: WatchList): Promise<void>
  /** The state a room's watch started with. */
  state(roomId: string): Promise<RoomState>
  /** Records what a settle left on disk, with the cursor built from it. */
  saveState(roomId: string, state: RoomState): Promise<void>
  /** The mark and the `running` card, on the first save of a group (§4 step 2). */
  openCard(card: CardOpen): Promise<string>
  /** Supersedes or drops the running card and fans the change out (§4 steps 5–7). */
  settleCard(card: CardSettle): Promise<void>
  noteDigest(digest: Digest): Promise<void>
  report(context: string, error: unknown): void
}

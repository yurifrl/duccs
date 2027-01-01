import { randomUUID } from "node:crypto"
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import {
  CommandError,
  MAX_MESSAGE_PICTURE_BYTES,
  MAX_PICTURE_BYTES,
  type Picture,
  type PictureExtension,
  PictureIdSchema,
  type PictureType,
  pictureType,
  UNPOSTED_PICTURE_TTL_MS,
} from "@duck/contracts"

import { describeError, type Logger } from "../log"
import type { RefKind } from "./message-refs"

/**
 * The pictures messages hold (§6, §12), as files: `<room>/<id>` for one a message holds, and
 * `<room>/unposted/<id>` for one uploaded and not posted yet. The room's folder is the ownership
 * check, because a path is only ever built from the room that asks, and the id carries the type,
 * so no index or database row stands beside the files.
 */
export interface PictureStore {
  /** Whether pictures can be kept here at all; a client offers attaching only when they can. */
  readonly available: boolean
  /** Keeps an uploaded picture until a message holds it, or until it expires. */
  add(roomId: string, bytes: Uint8Array): Promise<Picture>
  /** Gives one message its pictures. Safe to repeat, so a retried post is not refused. */
  pin: RefKind<"picture">
  /** A picture a message of this room holds. */
  read(roomId: string, id: string): Promise<{ mediaType: PictureType; bytes: Uint8Array }>
  /** Removes posted pictures whose messages are gone. */
  remove(roomId: string, ids: readonly string[]): Promise<void>
  removeRoom(roomId: string): Promise<void>
  /** Removes expired uploads from every room. A failure is logged, never thrown. */
  prune(): Promise<void>
}

export interface PictureStoreOptions {
  /** The folder that holds one folder per room. */
  dir: string
  log: Logger
  now?: () => number
}

const UNPOSTED = "unposted"

/** How each format begins. What a file is comes from its bytes, never from what the client says. */
const SIGNATURES: Record<PictureExtension, (bytes: Uint8Array) => boolean> = {
  png: (bytes) => holds(bytes, 0, "\x89PNG\r\n\x1a\n"),
  jpg: (bytes) => holds(bytes, 0, "\xff\xd8\xff"),
  gif: (bytes) => holds(bytes, 0, "GIF87a") || holds(bytes, 0, "GIF89a"),
  webp: (bytes) => holds(bytes, 0, "RIFF") && holds(bytes, 8, "WEBP"),
}

export function openPictureStore({ dir, log, now = Date.now }: PictureStoreOptions): PictureStore {
  /** The one place a room id becomes a path. */
  function roomFolder(roomId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(roomId)) throw new CommandError("invalid", "No such chat.")
    return join(dir, roomId)
  }

  /** The one place a picture id becomes a path: where it is once posted, and where it waits before. */
  function filesOf(roomId: string, id: string) {
    const folder = roomFolder(roomId)
    if (!PictureIdSchema.safeParse(id).success) throw new CommandError("invalid", "No such picture.")
    return { posted: join(folder, id), unposted: join(folder, UNPOSTED, id) }
  }

  async function pruneRoom(roomId: string): Promise<void> {
    try {
      const folder = join(roomFolder(roomId), UNPOSTED)
      const names = await unlessGone(readdir(folder)) ?? []
      await Promise.all(names.map(async (name) => {
        const path = join(folder, name)
        const file = await unlessGone(stat(path))
        if (file && now() - file.mtimeMs > UNPOSTED_PICTURE_TTL_MS) await rm(path, { force: true })
      }))
    } catch (error) {
      log.warn("pictures", "expired uploads could not be removed", { roomId, error: describeError(error) })
    }
  }

  return {
    available: true,

    async add(roomId, bytes) {
      if (bytes.length > MAX_PICTURE_BYTES) throw new CommandError("too_large", "This picture is too large.")
      const extension = extensionOf(bytes)
      if (!extension) throw new CommandError("invalid", "Attach a PNG, JPEG, GIF or WebP picture.")
      const id = `pic_${randomUUID()}.${extension}`
      const { unposted } = filesOf(roomId, id)
      await mkdir(join(roomFolder(roomId), UNPOSTED), { recursive: true })
      // The reply does not wait for old uploads to go.
      void pruneRoom(roomId)
      // The id is handed out only after the write, so nobody can name a half-written file.
      await writeFile(unposted, bytes, { flag: "wx" })
      return { id, mediaType: pictureType(id) }
    },

    async pin(roomId, refs) {
      const files = [...new Set(refs.map(({ id }) => id))].map((id) => filesOf(roomId, id))
      // Measured before anything moves, so a refused message leaves every upload where it was.
      const sizes = await Promise.all(files.map(async ({ unposted, posted }) => {
        const file = await unlessGone(stat(unposted)) ?? await unlessGone(stat(posted))
        if (!file) throw gone()
        return file.size
      }))
      if (sizes.reduce((total, size) => total + size, 0) > MAX_MESSAGE_PICTURE_BYTES) {
        throw new CommandError("too_large", "These pictures are too large for one message.")
      }
      await Promise.all(files.map(async ({ unposted, posted }) => {
        const moved = await unlessGone(rename(unposted, posted).then(() => true))
        // Nothing to move: an earlier try of the same post moved it, or it expired.
        if (!moved && !await unlessGone(stat(posted))) throw gone()
      }))
      return refs.map((ref) => ({ ...ref, mediaType: pictureType(ref.id) }))
    },

    async read(roomId, id) {
      const bytes = await unlessGone(readFile(filesOf(roomId, id).posted))
      if (!bytes) throw new CommandError("missing", "This picture is no longer here.")
      return { mediaType: pictureType(id), bytes }
    },

    async remove(roomId, ids) {
      await Promise.all(ids.map((id) => rm(filesOf(roomId, id).posted, { force: true })))
    },

    async removeRoom(roomId) {
      await rm(roomFolder(roomId), { recursive: true, force: true })
    },

    async prune() {
      try {
        const rooms = await unlessGone(readdir(dir, { withFileTypes: true })) ?? []
        await Promise.all(rooms.filter((entry) => entry.isDirectory()).map(({ name }) => pruneRoom(name)))
      } catch (error) {
        log.warn("pictures", "the pictures folder could not be read", { error: describeError(error) })
      }
    },
  }
}

/** Where there is no data folder there is nowhere to keep a picture. */
export function absentPictureStore(): PictureStore {
  const refuse = async (): Promise<never> => {
    throw new CommandError("unavailable", "Pictures cannot be kept on this server.")
  }
  const nothing = async () => {}
  return {
    available: false, add: refuse, pin: refuse, read: refuse, remove: nothing, removeRoom: nothing, prune: nothing,
  }
}

function gone(): CommandError {
  return new CommandError("stale", "Attach this picture again.")
}

function holds(bytes: Uint8Array, at: number, text: string): boolean {
  return Buffer.from(bytes.subarray(at, at + text.length)).toString("latin1") === text
}

function extensionOf(bytes: Uint8Array): PictureExtension | undefined {
  return (Object.keys(SIGNATURES) as PictureExtension[]).find((extension) => SIGNATURES[extension](bytes))
}

/** What the file system answered, or nothing when the file is not there. */
async function unlessGone<T>(answer: Promise<T>): Promise<T | undefined> {
  try {
    return await answer
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw error
  }
}

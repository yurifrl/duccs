import { createReadStream } from "node:fs"
import { readFile, stat } from "node:fs/promises"

import { MAX_DIFF_FILE_BYTES } from "@duck/contracts"

import { looksBinary } from "./diff"

/**
 * One file as the watcher reads it (§4). Hashing is what decides whether a save
 * changed anything — "a save whose bytes did not change records no change and
 * wakes no duck" — and the content is kept only when it is text and small
 * enough, because it is the `before` side of the next diff.
 */

export interface FileSnapshot {
  exists: boolean
  /** sha256 of the bytes, hex; empty when the file is gone. */
  hash: string
  size: number
  /** Last write, epoch ms; catch-up orders a backlog by it (§4). */
  mtimeMs?: number
  /** The text, when the file is text and at or below `MAX_DIFF_FILE_BYTES`. */
  content?: string
  /** Above `MAX_DIFF_FILE_BYTES`: hashed, never read whole (§11). */
  tooLarge?: boolean
  /** A NUL in the first block of bytes: no diff is ever attempted (§4). */
  binary?: boolean
}

/**
 * Reads one watched path — absolute, the way a watch list names it — or reports it as gone.
 * Only a path that is not there is gone: a stat that fails for any other reason (a denied
 * folder, a loop) leaves the file's state unknown, and the failure travels to the caller
 * rather than being read as a deletion nothing on disk supports (§4).
 */
export async function snapshot(path: string): Promise<FileSnapshot> {
  let size: number
  let mtimeMs: number
  try {
    const info = await stat(path)
    if (!info.isFile()) return { exists: false, hash: "", size: 0 }
    size = info.size
    mtimeMs = info.mtimeMs
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== "ENOENT" && code !== "ENOTDIR") throw error
    return { exists: false, hash: "", size: 0 }
  }
  if (size > MAX_DIFF_FILE_BYTES) {
    return { exists: true, hash: await hashStream(path), size, mtimeMs, tooLarge: true }
  }
  const bytes = await readFile(path)
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
  if (looksBinary(bytes)) return { exists: true, hash, size, mtimeMs, binary: true }
  return { exists: true, hash, size, mtimeMs, content: bytes.toString("utf8") }
}

/** The hash of a file too large to read whole, computed as it streams. */
function hashStream(absolute: string): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  const hasher = new Bun.CryptoHasher("sha256")
  createReadStream(absolute)
    .on("data", (chunk) => hasher.update(chunk))
    .on("error", reject)
    .on("end", () => resolve(hasher.digest("hex")))
  return promise
}

/** The hash of some text, which is what a test compares against. */
export function hashOfText(text: string): string {
  return new Bun.CryptoHasher("sha256").update(text).digest("hex")
}

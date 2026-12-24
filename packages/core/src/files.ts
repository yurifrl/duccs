import { mkdir, open, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

import { type FileReadReply, type FileWriteReply, MAX_EDIT_FILE_BYTES } from "@duck/contracts"
import { type WatchRules, watchedPath } from "@duck/contracts/watch-paths"

import { CommandRefusedError } from "./client/commands"

/**
 * The interface's own two file commands (§10): the editor opens one file at a time by its
 * full path, and only where the rooms watch. They are the only place the core touches a
 * watched file for the interface, and the check is the same `watchedPath` a duck's read goes
 * through: resolved first, refused inside the app's own data folder, contained against the
 * links on the way (§7). One rule for both callers, so the two answers cannot drift.
 */

/** One file's text, cut at the size a save may carry (§10). */
export async function readWatchedFile(
  path: string,
  rules: WatchRules,
  dataDir: string,
): Promise<FileReadReply> {
  const opened = await watchedPath(rules, dataDir, path)
  if ("refusal" in opened) throw new CommandRefusedError(opened.refusal)
  const handle = await open(opened.absolute, "r")
  try {
    if (!(await handle.stat()).isFile()) throw new CommandRefusedError("Select a regular text file")
    const bytes = Buffer.alloc(MAX_EDIT_FILE_BYTES + 1)
    let size = 0
    while (size < bytes.length) {
      const read = await handle.read(bytes, size, bytes.length - size, size)
      if (!read.bytesRead) break
      size += read.bytesRead
    }
    const truncated = size > MAX_EDIT_FILE_BYTES
    const data = bytes.subarray(0, Math.min(size, MAX_EDIT_FILE_BYTES))
    const text = data.toString("utf8")
    if (text.includes("\0") || (!truncated && !Buffer.from(text).equals(data))) {
      throw new CommandRefusedError("Only UTF-8 text files can be edited")
    }
    return { path: opened.absolute, text, truncated }
  } finally {
    await handle.close()
  }
}

/** Writes one file whole, creating its folder, and answers what it took (§10). */
export async function writeWatchedFile(
  path: string,
  text: string,
  rules: WatchRules,
  dataDir: string,
  expected?: string | null,
): Promise<FileWriteReply> {
  const bytes = Buffer.byteLength(text, "utf8")
  if (bytes > MAX_EDIT_FILE_BYTES) {
    throw new CommandRefusedError(
      `"${path}" is ${bytes} bytes; a save carries at most ${MAX_EDIT_FILE_BYTES}`,
    )
  }
  const opened = await watchedPath(rules, dataDir, path)
  if ("refusal" in opened) throw new CommandRefusedError(opened.refusal)
  // null means create exclusively. Omitted expectations preserve older clients.
  if (typeof expected === "string") {
    const current = await readWatchedFile(path, rules, dataDir)
    if (current.truncated || current.text !== expected) {
      throw new CommandRefusedError("Changed on disk. Compare your draft before saving.")
    }
  }
  await mkdir(dirname(opened.absolute), { recursive: true })
  await writeFile(opened.absolute, text, { flag: expected === null ? "wx" : "w" })
  return { path: opened.absolute, bytes }
}

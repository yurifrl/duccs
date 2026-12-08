import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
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
  const size = (await stat(opened.absolute)).size
  const text = await readFile(opened.absolute, "utf8")
  const cut = text.length > MAX_EDIT_FILE_BYTES
  return {
    path: opened.absolute,
    text: cut ? text.slice(0, MAX_EDIT_FILE_BYTES) : text,
    truncated: cut || size > MAX_EDIT_FILE_BYTES,
  }
}

/** Writes one file whole, creating its folder, and answers what it took (§10). */
export async function writeWatchedFile(
  path: string,
  text: string,
  rules: WatchRules,
  dataDir: string,
): Promise<FileWriteReply> {
  const bytes = Buffer.byteLength(text, "utf8")
  if (bytes > MAX_EDIT_FILE_BYTES) {
    throw new CommandRefusedError(
      `"${path}" is ${bytes} bytes; a save carries at most ${MAX_EDIT_FILE_BYTES}`,
    )
  }
  const opened = await watchedPath(rules, dataDir, path)
  if ("refusal" in opened) throw new CommandRefusedError(opened.refusal)
  await mkdir(dirname(opened.absolute), { recursive: true })
  await writeFile(opened.absolute, text)
  return { path: opened.absolute, bytes }
}

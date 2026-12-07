import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, relative, resolve } from "node:path"

import { type FileReadReply, type FileWriteReply, MAX_EDIT_FILE_BYTES } from "@duck/contracts"

/**
 * The interface's own two file commands (§10): the editor reads and writes one
 * file at a time, always inside the project root. They are the only place the
 * core touches a project file, so the path check lives with them.
 */

/** A path the editor named, resolved against the root, or refused (§10). */
function inside(root: string, path: string): string {
  if (isAbsolute(path)) throw new Error(`"${path}" is absolute; the editor works inside the project`)
  const base = resolve(root)
  const full = resolve(base, path)
  const back = relative(base, full)
  if (back === "" || back.startsWith("..") || isAbsolute(back)) {
    throw new Error(`"${path}" is outside the project root`)
  }
  return full
}

/** One file's text, cut at the size a save may carry (§10). */
export function readProjectFile(root: string, path: string): FileReadReply {
  const full = inside(root, path)
  const size = statSync(full).size
  const text = readFileSync(full, "utf8")
  const cut = text.length > MAX_EDIT_FILE_BYTES
  return {
    path,
    text: cut ? text.slice(0, MAX_EDIT_FILE_BYTES) : text,
    truncated: cut || size > MAX_EDIT_FILE_BYTES,
  }
}

/** Writes one file whole, creating its folder, and answers what it took (§10). */
export function writeProjectFile(root: string, path: string, text: string): FileWriteReply {
  const bytes = Buffer.byteLength(text, "utf8")
  if (bytes > MAX_EDIT_FILE_BYTES) {
    throw new Error(`"${path}" is ${bytes} bytes; a save carries at most ${MAX_EDIT_FILE_BYTES}`)
  }
  const full = inside(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
  return { path, bytes }
}

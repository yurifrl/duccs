import { readFile } from "node:fs/promises"
import { join } from "node:path"

import {
  MAX_DIFF_FILE_BYTES,
  type CoreServices,
  type FileMatch,
  type HookSubscription,
} from "@duck/contracts"

import { isInternal, scanFiles, watchRules } from "./match"

/**
 * The `files.search` hook (§2, §7): the rest of the app asks the watcher where a
 * string appears, and the watcher answers only from what the room watches. Names
 * are matched first, so a file whose name holds the query is found even when the
 * query is longer than any line in it.
 */

/** Files looked at in one search; a room with more than this is answered from its first slice. */
const SCAN_LIMIT = 2000

/** Matches returned for one query, which is what the tool part can show. */
const MAX_MATCHES = 50

/** Lines reported per file, so one long file cannot fill the answer. */
const LINES_PER_FILE = 3

export function filesSearchHook(services: CoreServices): HookSubscription {
  return {
    hook: "files.search",
    async handler(payload) {
      const query = payload.query.trim()
      if (query.length === 0) return { matches: [] }
      const port = services.watch
      const rules = watchRules(port.projectRoot, payload.watch.paths)
      const files = await scanFiles(port.projectRoot, rules, SCAN_LIMIT)
      const matches = await search(port.projectRoot, files, query)
      return { matches }
    },
  }
}

async function search(root: string, files: readonly string[], query: string): Promise<FileMatch[]> {
  const needle = query.toLowerCase()
  const found: FileMatch[] = []
  for (const path of files) {
    if (found.length >= MAX_MATCHES) break
    if (isInternal(path)) continue
    if (path.toLowerCase().includes(needle)) {
      found.push({ path })
      continue
    }
    for (const hit of await linesIn(join(root, path), needle)) {
      found.push({ path, line: hit.line, text: hit.text })
      if (found.length >= MAX_MATCHES) break
    }
  }
  return found
}

/** The first lines of one file that hold the query, at most `LINES_PER_FILE` of them. */
async function linesIn(
  absolute: string,
  needle: string,
): Promise<{ line: number; text: string }[]> {
  let text: string
  try {
    const bytes = await readFile(absolute)
    if (bytes.byteLength > MAX_DIFF_FILE_BYTES) return []
    if (bytes.subarray(0, 8000).includes(0)) return []
    text = bytes.toString("utf8")
  } catch {
    return []
  }
  const hits: { line: number; text: string }[] = []
  const lines = text.split("\n")
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ""
    if (!line.toLowerCase().includes(needle)) continue
    hits.push({ line: index + 1, text: line.trim() })
    if (hits.length >= LINES_PER_FILE) break
  }
  return hits
}

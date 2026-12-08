import { readFile } from "node:fs/promises"

import {
  type CoreServices,
  type FileMatch,
  type HookSubscription,
  MAX_DIFF_FILE_BYTES,
  MAX_SEARCH_SCAN_FILES,
} from "@duck/contracts"
import { scanFiles, watchRules } from "@duck/contracts/watch-paths"

/**
 * The `files.search` hook (§2, §7): the rest of the app asks the watcher where a
 * string appears, and the watcher answers only from what the room watches. Names
 * are matched first, so a file whose name holds the query is found even when the
 * query is longer than any line in it.
 */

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
      const rules = watchRules(payload.watch.paths)
      const files = await scanFiles(rules, services.paths.dataDir, MAX_SEARCH_SCAN_FILES)
      const matches = await search(files, query)
      return { matches }
    },
  }
}

async function search(files: readonly string[], query: string): Promise<FileMatch[]> {
  const needle = query.toLowerCase()
  const found: FileMatch[] = []
  for (const path of files) {
    if (found.length >= MAX_MATCHES) break
    if (path.toLowerCase().includes(needle)) {
      found.push({ path })
      continue
    }
    for (const hit of await linesIn(path, needle)) {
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

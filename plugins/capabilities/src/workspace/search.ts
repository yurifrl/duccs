import {
  MAX_SEARCH_FILE_BYTES,
  MAX_SEARCH_SCAN_FILES,
  MAX_TOOL_SEARCH_MATCHES,
  type Tool,
  type ToolContext,
} from "@duck/contracts"
import { isInternal } from "@duck/contracts/watch-paths"
import { z } from "zod"
import { readdir, stat } from "node:fs/promises"
import { join } from "node:path"

import { resolveMountPath } from "../mounts"
import { bounded } from "../output"
import { fsErrorLine, readTextFile } from "./paths"

export const searchParameters = z.object({
  /** How to find a line, as a JavaScript regular expression, e.g. `TODO|FIXME` (§7). */
  pattern: z.string().min(1).describe("A JavaScript regular expression to match each line."),
  /** One file or a folder, absolute inside a mount (§7). A folder is searched whole. */
  path: z.string().min(1).describe("File or folder to search, such as /work."),
})

/** Folders whose contents are never the duck's own writing, so a search walks past them. */
const SKIP_FOLDERS = new Set(["node_modules", ".git"])

/** The lines of one file that match, as `path:line: text`. */
function matchesIn(text: string, path: string, match: RegExp, found: string[]): void {
  const lines = text.split("\n")
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ""
    if (!match.test(line)) continue
    found.push(`${path}:${index + 1}: ${line.trimEnd()}`)
    if (found.length >= MAX_TOOL_SEARCH_MATCHES) return
  }
}

/**
 * Walks one folder, collecting matches in name order so the answer is stable between calls. A
 * symlink is not followed: a link back up the tree would make the walk endless, and the mount
 * already names everything the duck may see.
 */
async function searchFolder(
  absolute: string,
  path: string,
  match: RegExp,
  found: string[],
  scanned: { files: number },
  maxFiles: number,
  exclude?: string,
): Promise<void> {
  let entries
  try {
    entries = await readdir(absolute, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))

  for (const entry of entries) {
    if (found.length >= MAX_TOOL_SEARCH_MATCHES || scanned.files >= maxFiles) return
    const childAbsolute = join(absolute, entry.name)
    if (exclude && isInternal(exclude, childAbsolute)) continue
    const childPath = `${path}/${entry.name}`
    if (entry.isDirectory()) {
      if (!SKIP_FOLDERS.has(entry.name)) {
        await searchFolder(childAbsolute, childPath, match, found, scanned, maxFiles, exclude)
      }
      continue
    }
    if (!entry.isFile()) continue

    // `readTextFile` also skips what a search cannot read as text: a binary, or a file too big.
    scanned.files += 1
    const file = await readTextFile(childAbsolute, childPath, MAX_SEARCH_FILE_BYTES)
    if ("error" in file) continue
    matchesIn(file.text, childPath, match, found)
  }
}

/**
 * Every line of one file or folder that matches, capped on both matches and files opened.
 * `maxFiles` defaults to the grant and a test passes a shorter one, so the file cap is exercised
 * on a folder that costs nothing to build.
 */
export async function runSearch(
  input: { pattern: string; path: string },
  mounts: ToolContext["mounts"],
  maxFiles: number = MAX_SEARCH_SCAN_FILES,
  ctx?: ToolContext,
): Promise<{ output: string }> {
  const { pattern, path } = input
  const found = await resolveMountPath(mounts, path, { ctx })
  if ("error" in found) return { output: found.error }

  let match: RegExp
  try {
    match = new RegExp(pattern)
  } catch (error) {
    return {
      output: `${String((error as Error).message)} — send a JavaScript regular expression, such as TODO|FIXME.`,
    }
  }

  let details
  try {
    details = await stat(found.absolute)
  } catch (error) {
    return { output: fsErrorLine(error, path) }
  }

  const lines: string[] = []
  const scanned = { files: 0 }
  if (details.isDirectory()) {
    await searchFolder(found.absolute, path, match, lines, scanned, maxFiles, found.exclude)
  } else if (details.isFile()) {
    scanned.files += 1
    const file = await readTextFile(found.absolute, path, MAX_SEARCH_FILE_BYTES)
    if ("error" in file) return { output: file.error }
    matchesIn(file.text, path, match, lines)
  } else {
    return { output: `${path} is not a file or a folder.` }
  }

  const notes: string[] = []
  if (lines.length >= MAX_TOOL_SEARCH_MATCHES) {
    notes.push(`[stopped after ${MAX_TOOL_SEARCH_MATCHES} matches; narrow the pattern or the folder]`)
  }
  if (scanned.files >= maxFiles) {
    notes.push(`[stopped after ${maxFiles} files; narrow the folder]`)
  }
  if (lines.length === 0) {
    const why = `no line in ${path} matches ${pattern}`
    return { output: notes.length === 0 ? why : `${why}\n${notes.join("\n")}` }
  }
  return { output: bounded([lines.join("\n"), ...notes].join("\n")) }
}

/**
 * `search` (§7): every line that matches a regular expression, answered as `path:line: text` so the
 * duck can go straight to `read` and `edit`. Answers are capped, and the cap says so: a search that
 * filled the transcript would have cost more than the read it was meant to save.
 */
export const search: Tool = {
  name: "search",
  description:
    "Search a file or a folder for a JavaScript regular expression and get every matching line as " +
    `path:line: text. Skips binary files, node_modules and .git, and stops at ${MAX_TOOL_SEARCH_MATCHES} matches.`,
  parameters: searchParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    return await runSearch(searchParameters.parse(args), ctx.mounts, MAX_SEARCH_SCAN_FILES, ctx)
  },
}

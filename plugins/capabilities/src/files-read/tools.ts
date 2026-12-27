import { readFile as readText } from "node:fs/promises"
import {
  MAX_SEARCH_SCAN_FILES,
  MAX_TOOL_LIST_ENTRIES,
  MAX_TOOL_READ_BYTES,
  MAX_TOOL_SEARCH_MATCHES,
  requireLocalPaths,
  type Tool,
  type ToolContext,
} from "@duck/contracts"
import { fileAccess, scanFiles, watchedPath, watchRules } from "@duck/contracts/watch-paths"
import { z } from "zod"

import { bounded } from "../output"

/** The `errno` code a failed file call carries, without trusting the thrown value's shape. */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined
  return String(error.code)
}

/** The tool reads its room and its live grants once, even when searching many files. */
async function watched(ctx: ToolContext) {
  const { dataDir } = requireLocalPaths(ctx.services)
  const [lists, folders] = await Promise.all([
    ctx.services.watch.lists(),
    ctx.services.workspaces?.forDuck(ctx.roomId, ctx.duckId),
  ])
  const paths = lists.find((entry) => entry.roomId === ctx.roomId)?.watch.paths ?? []
  return {
    dataDir,
    paths: [...paths, ...(folders ?? []).map(({ root }) => root)],
    access: fileAccess(paths, folders ?? []),
    // A grant covers the attached item. Keep its name literal, even if it contains glob syntax.
    searchRules: () => watchRules(paths, (folders ?? []).map((folder) => ({
      ...folder, watches: [{ path: folder.root, kind: folder.kind, enabled: true }],
    }))),
  }
}

/**
 * What a read opens (§7): the room's own watch list, through the one rule the core's editor
 * commands use too — resolved first, refused inside the app's data folder, contained against
 * the links on the way. A refusal is a line the duck can act on.
 */
async function watchable(
  ctx: ToolContext,
  path: string,
): Promise<{ absolute: string } | { error: string }> {
  const { access, dataDir } = await watched(ctx)
  const opened = await watchedPath(access, dataDir, path)
  return "refusal" in opened ? { error: opened.refusal } : opened
}

export const readFileParameters = z.object({
  /** Absolute, the way the watch list names it. */
  path: z.string().min(1),
})

/** One watched file, cut to the tool read budget (§5, §7). */
export const readFile: Tool = {
  name: "read_file",
  description:
    "Read a shared workspace file or a file this room watches. Give its full path on this computer and get " +
    "its text back; a file inside a watched folder may be read too.",
  parameters: readFileParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { path } = readFileParameters.parse(args)
    const located = await watchable(ctx, path)
    if ("error" in located) return { output: located.error }

    try {
      return { output: bounded(await readText(located.absolute, "utf8"), MAX_TOOL_READ_BYTES) }
    } catch (error) {
      const code = codeOf(error)
      if (code === "ENOENT") {
        return { output: `There is no file at \`${path}\`.` }
      }
      if (code === "EISDIR") {
        return {
          output: `\`${path}\` is a folder; read_file reads one file, so name one inside it.`,
        }
      }
      const reason = error instanceof Error ? error.message : String(error)
      return { output: `Could not read \`${path}\`: ${reason}.` }
    }
  },
}

export const listFilesParameters = z.object({})

/** The room's watch entries, one per line: what a person asked this room to watch (§4). */
export const listFiles: Tool = {
  name: "list_files",
  description: "List the shared workspace roots and watched entries, one full path per line.",
  parameters: listFilesParameters,
  afterCrash: "rerun",
  async execute(_args, ctx) {
    const { paths } = await watched(ctx)
    if (paths.length === 0) return { output: "This room watches no files." }
    const kept = paths.slice(0, MAX_TOOL_LIST_ENTRIES)
    if (paths.length > kept.length) {
      kept.push(`[stopped after ${MAX_TOOL_LIST_ENTRIES} entries]`)
    }
    return { output: kept.join("\n") }
  },
}

export const searchFilesParameters = z.object({
  /** A JavaScript regular expression, run against each line of each watched file. */
  pattern: z.string().min(1),
})

/** One line per match, `path:line: text`, over the watched files only (§4). */
export const searchFiles: Tool = {
  name: "search_files",
  description:
    "Search shared workspaces and watched files with a JavaScript regular expression, one match per line " +
    "as `path:line: text`, with the full path. A watched folder is searched through its files. " +
    "Read-only and limited to this duck’s grants.",
  parameters: searchFilesParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { pattern } = searchFilesParameters.parse(args)
    let regex: RegExp
    try {
      regex = new RegExp(pattern)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      return { output: `\`${pattern}\` is not a valid regular expression: ${reason}.` }
    }

    const { paths: watchedPaths, access, searchRules, dataDir } = await watched(ctx)
    if (watchedPaths.length === 0) {
      return { output: "This room watches no files, so there is nothing to search." }
    }

    const files = await scanFiles(searchRules(), dataDir, MAX_SEARCH_SCAN_FILES)
    const matches: string[] = []
    let searched = 0
    for (const path of files) {
      // A watched path may name a file a save will create, or one this build cannot read:
      // it is skipped rather than failing the whole search.
      if ("refusal" in await watchedPath(access, dataDir, path)) continue
      let text: string
      try {
        text = await readText(path, "utf8")
      } catch {
        continue
      }
      searched += 1

      for (const [index, line] of text.split("\n").entries()) {
        if (regex.test(line)) matches.push(`${path}:${index + 1}: ${line}`)
        if (matches.length >= MAX_TOOL_SEARCH_MATCHES) break
      }
      if (matches.length >= MAX_TOOL_SEARCH_MATCHES) break
    }

    if (matches.length > 0) {
      const capped =
        matches.length >= MAX_TOOL_SEARCH_MATCHES
          ? `\n[stopped after ${MAX_TOOL_SEARCH_MATCHES} matches; narrow the pattern]`
          : ""
      return { output: bounded(`${matches.join("\n")}${capped}`) }
    }
    if (searched === 0) {
      return { output: "The watched entries name no file this capability can read." }
    }
    return { output: `No watched file matches \`${pattern}\`.` }
  },
}

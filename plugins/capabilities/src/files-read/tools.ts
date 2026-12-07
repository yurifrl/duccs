import {
  MAX_TOOL_LIST_ENTRIES,
  MAX_TOOL_READ_BYTES,
  MAX_TOOL_SEARCH_MATCHES,
  type Tool,
  type ToolContext,
  WATCH_MOUNT,
} from "@duck/contracts"
import { readFile as readText } from "node:fs/promises"
import { z } from "zod"

import { containPath } from "../mounts"
import { bounded } from "../output"

/**
 * `/watch/src/a.ts`, `/src/a.ts` and `src/a.ts` all name the same project file: the mount is how
 * the duck sees the project, not a host folder it may escape from (§7).
 */
async function locate(
  root: string,
  path: string,
): Promise<{ absolute: string } | { error: string }> {
  const underMount = path.startsWith(`${WATCH_MOUNT}/`) ? path.slice(WATCH_MOUNT.length) : path
  const contained = await containPath(root, underMount.replace(/^\/+/, ""))
  if (contained === undefined) {
    return {
      error: `\`${path}\` is outside the room's project, and this capability reads only inside it.`,
    }
  }
  return contained
}

/** The `errno` code a failed file call carries, without trusting the thrown value's shape. */
function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined
  return String(error.code)
}

/** The room's watch list, as the core holds it: a table read, so it is awaited (§4, §12). */
async function watched(ctx: ToolContext): Promise<string[]> {
  const lists = await ctx.services.watch.lists()
  return lists.find((entry) => entry.roomId === ctx.roomId)?.watch.paths ?? []
}

export const readFileParameters = z.object({
  /** Project-relative, the way a watch list names it; `/watch/` may prefix it. */
  path: z.string().min(1),
})

/** One file of the room's project, cut to the tool read budget (§5, §7). */
export const readFile: Tool = {
  name: "read_file",
  description:
    "Read one file of the room's project, read-only. Give the path the way the project names it " +
    "(`/watch/` may prefix it) and get its text back.",
  parameters: readFileParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { path } = readFileParameters.parse(args)
    const root = ctx.services.watch.projectRoot
    const located = await locate(root, path)
    if ("error" in located) return { output: located.error }

    try {
      return { output: bounded(await readText(located.absolute, "utf8"), MAX_TOOL_READ_BYTES) }
    } catch (error) {
      const code = codeOf(error)
      if (code === "ENOENT") {
        return { output: `The room's project has no file at \`${path}\`.` }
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
  description: "List the files this room watches, one project-relative path per line.",
  parameters: listFilesParameters,
  afterCrash: "rerun",
  async execute(_args, ctx) {
    const paths = await watched(ctx)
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
    "Search the room's watched files with a JavaScript regular expression, one match per line " +
    "as `path:line: text`. Read-only, and bounded to the watched files.",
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

    const watchedPaths = await watched(ctx)
    if (watchedPaths.length === 0) {
      return { output: "This room watches no files, so there is nothing to search." }
    }

    const root = ctx.services.watch.projectRoot
    const matches: string[] = []
    let searched = 0
    for (const path of watchedPaths) {
      const located = await locate(root, path)
      // A watch entry may be a glob, or name a file a save will create: one that cannot be read
      // as a file here is skipped rather than failing the whole search.
      if ("error" in located) continue

      let text: string
      try {
        text = await readText(located.absolute, "utf8")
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

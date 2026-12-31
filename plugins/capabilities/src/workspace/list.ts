import { MAX_TOOL_LIST_ENTRIES, type Tool, type ToolContext } from "@duck/contracts"
import { isInternal } from "@duck/contracts/watch-paths"
import { z } from "zod"
import { readdir, stat } from "node:fs/promises"

import { resolveMountPath } from "../mounts"
import { fsErrorLine } from "./paths"

export const listParameters = z.object({
  /** A folder absolute inside a mount (§7). Left out, the call lists the duck's folders. */
  path: z
    .string()
    .min(1)
    .optional()
    .describe("Folder to list, such as /work. Left out, lists the folders this duck has."),
})

/**
 * One folder's entries, in name order, with subfolders marked by a trailing `/`. `maxEntries`
 * defaults to the grant and a test passes a shorter one, so the cut is exercised on a folder that
 * costs nothing to build.
 */
export async function runList(
  path: string | undefined,
  mounts: ToolContext["mounts"],
  maxEntries: number = MAX_TOOL_LIST_ENTRIES,
  ctx?: ToolContext,
): Promise<{ output: string }> {
  if (path === undefined) {
    const shared = ctx ? await ctx.services.workspaces?.forDuck(ctx.roomId, ctx.duckId) : undefined
    const named = [...Object.keys(mounts).map((name) => name + "/"),
      ...(shared ?? []).map((item) => item.root + (item.kind === "dir" ? "/" : ""))].sort()
    if (named.length === 0) return { output: "This duck has no folders mounted." }
    return { output: named.join("\n") }
  }

  const found = await resolveMountPath(mounts, path, { ctx })
  if ("error" in found) return { output: found.error }

  try {
    const details = await stat(found.absolute)
    if (!details.isDirectory()) return { output: `${path} is a file; read it instead.` }
    const entries = await readdir(found.absolute, { withFileTypes: true })
    if (entries.length === 0) return { output: `${path} is empty.` }
    const lines = entries
      .filter((entry) => !found.exclude || (!entry.isSymbolicLink() && !isInternal(found.exclude, found.absolute + "/" + entry.name)))
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
      .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    const kept = lines.slice(0, maxEntries)
    if (lines.length > kept.length) {
      kept.push(`[stopped after ${maxEntries} entries; list a folder inside this one]`)
    }
    return { output: kept.join("\n") }
  } catch (error) {
    return { output: fsErrorLine(error, path) }
  }
}

/**
 * `list` (§7): one folder's entries, subfolders marked with a trailing `/` so the model can tell a
 * folder from a file without a second call. With no path it lists the mounts themselves, which is
 * how a duck finds out what it has instead of guessing a folder that was never granted.
 */
export const list: Tool = {
  name: "list",
  description:
    "List one folder's entries, subfolders ending in /. Called with no path, it lists the folders " +
    "this duck has. Absolute paths inside a mount: /work, /home, /skills/<name>, /watch.",
  parameters: listParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    return await runList(listParameters.parse(args).path, ctx.mounts, MAX_TOOL_LIST_ENTRIES, ctx)
  },
}

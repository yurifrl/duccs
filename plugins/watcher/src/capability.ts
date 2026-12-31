import {
  requireLocalPaths, workspaceGrant, type Capability, type Tool, type ToolContext, type ToolResult, type RoomWatch,
} from "@duck/contracts"
import { isInternal, normalizeWatchPath } from "@duck/contracts/watch-paths"
import { z } from "zod"

/**
 * The `files.watch` capability of §4: the tools a duck uses to change what its
 * room watches. The list lives in the core's host table; every tool is one
 * `WatchPort` write, so the watcher task sees the change through
 * `onListsChanged` and the next watch starts from it.
 */

const WatchListArgs = z.object({
  paths: z.array(z.string().min(1)).min(1).describe("Absolute paths or globs."),
})

const NO_PATH = z.object({})

/** One room's current list, as the tools read and rewrite it. */
async function listOf(roomId: string, ctx: ToolContext): Promise<RoomWatch | undefined> {
  const port = ctx.services.watch
  const lists = await port.lists()
  return lists.find((entry) => entry.roomId === roomId)
}

export const watchTools: Tool[] = [
  {
    name: "watch_add",
    description:
      "Add absolute paths or globs to what this room watches, so a save in them wakes the room.",
    parameters: WatchListArgs,
    afterCrash: "interrupt",
    async execute(args, ctx): Promise<ToolResult> {
      const { paths } = WatchListArgs.parse(args)
      const { dataDir } = requireLocalPaths(ctx.services)
      const port = ctx.services.watch
      const current = await listOf(ctx.roomId, ctx)
      const before = current?.watch.paths.length ?? 0
      const next = new Set(current?.watch.paths ?? [])
      for (const entry of paths) {
        // An entry is stored as a place on this computer, so `~/` is expanded and `..` flattened
        // before the app's own data folder is tested against it (§7, §12).
        const path = normalizeWatchPath(entry)
        if (path === undefined || isInternal(dataDir, path)) continue
        next.add(path)
      }
      if (next.size === before) {
        return {
          output: "Nothing added: no entry named a place on this computer that a room may watch.",
        }
      }
      try {
        await port.setList({ roomId: ctx.roomId, paths: [...next, ...(current?.paused ?? [])] })
      } catch (error) {
        // A refusal is a line the duck can correct from, not a turn that fails (§7).
        const refused = error as { code?: unknown; message?: unknown }
        if (refused.code !== "refused") throw error
        return { output: `Nothing added: ${String(refused.message ?? "")}` }
      }
      return { output: `Watching ${next.size} path${next.size === 1 ? "" : "s"} in this room.` }
    },
  },
  {
    name: "watch_remove",
    description: "Remove paths or globs from what this room watches.",
    parameters: WatchListArgs,
    afterCrash: "interrupt",
    async execute(args, ctx): Promise<ToolResult> {
      const { paths } = WatchListArgs.parse(args)
      const current = await listOf(ctx.roomId, ctx)
      if (!current) return { output: "This room watches nothing." }
      // An entry is compared as it is stored — absolute, `/`-separated — so `~/x` removes
      // the same entry a pick stored as `/home/you/x` (§7).
      const drop = new Set(paths.map((entry) => normalizeWatchPath(entry) ?? entry))
      const next = current.watch.paths.filter((path) => !drop.has(path))
      await ctx.services.watch.setList({ roomId: ctx.roomId, paths: [...next, ...(current.paused ?? [])] })
      const removed = current.watch.paths.length - next.length
      return { output: `Removed ${removed} path${removed === 1 ? "" : "s"}; ${next.length} left.` }
    },
  },
  {
    name: "watch_list",
    description: "List every path and glob this room watches.",
    parameters: NO_PATH,
    afterCrash: "rerun",
    async execute(_args, ctx): Promise<ToolResult> {
      const current = await listOf(ctx.roomId, ctx)
      const marked = current?.workspaces?.flatMap((folder) => {
        const grant = workspaceGrant(folder, ctx.duckId)
        return grant.context || grant.wake || grant.access !== "none"
          ? folder.watches.filter((entry) => entry.enabled).map((entry) => entry.path) : []
      }) ?? []
      const paths = [...(current?.watch.paths ?? []), ...marked]
      return { output: paths.length ? paths.join("\n") : "This room watches nothing." }
    },
  },
]

/** What a duck is told it can do, in one section (§3, §5). */
const PROMPT = `You can change what this room watches. \`watch_add\` takes full paths — a file, a folder
whose whole subtree it covers, or a glob, anywhere on this computer — \`watch_remove\` takes them away,
and \`watch_list\` shows what is watched now. The change takes effect for the next save, not for one
already recorded. Inside connected workspaces the person marks files in Files. Only list those marks.`

export const filesWatch: Capability = {
  id: "files.watch",
  description: "Watch files anywhere on the computer and tell the room what changed.",
  configSchema: z.object({}),
  tools: watchTools,
  promptSection: PROMPT,
  replay: "recorded",
}

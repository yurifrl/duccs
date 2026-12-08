import { z } from "zod"
import type { Capability, Tool, ToolContext, ToolResult, WatchList } from "@duck/contracts"

import { FILES_TAB_TYPE } from "./duck"
import { isInternal } from "./match"

/**
 * The `files.watch` capability of §4: the tools a duck uses to change what its
 * room watches. The list lives in the core's host table; every tool is one
 * `WatchPort` write, so the watcher task sees the change through
 * `onListsChanged` and the next watch starts from it.
 */

const WatchListArgs = z.object({
  paths: z.array(z.string().min(1)).min(1).describe("Project-relative paths or globs."),
})

const NO_PATH = z.object({})

/** One room's current list, as the tools read and rewrite it. */
async function listOf(roomId: string, ctx: ToolContext): Promise<WatchList | undefined> {
  const port = ctx.services.watch
  const lists = await port.lists()
  return lists.find((entry) => entry.roomId === roomId)?.watch
}

export const watchTools: Tool[] = [
  {
    name: "watch_add",
    description: "Add paths or globs to what this room watches, so a save in them wakes the room.",
    parameters: WatchListArgs,
    afterCrash: "interrupt",
    async execute(args, ctx): Promise<ToolResult> {
      const { paths } = WatchListArgs.parse(args)
      const added = paths.filter((path) => !isInternal(path))
      if (added.length === 0) {
        return { output: "Nothing added: those paths name the app's own folder." }
      }
      const port = ctx.services.watch
      const current = await listOf(ctx.roomId, ctx)
      const next = new Set(current?.paths ?? [])
      for (const path of added) next.add(path)
      await port.setList({ roomId: ctx.roomId, paths: [...next] })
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
      const drop = new Set(paths)
      const next = current.paths.filter((path) => !drop.has(path))
      const port = ctx.services.watch
      await port.setList({ roomId: ctx.roomId, paths: next })
      const removed = current.paths.length - next.length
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
      if (!current || current.paths.length === 0) return { output: "This room watches nothing." }
      return { output: current.paths.join("\n") }
    },
  },
]

/** What a duck is told it can do, in one section (§3, §5). */
const PROMPT = `You can change what this room watches. \`watch_add\` takes project-relative paths or globs,
\`watch_remove\` takes them away, and \`watch_list\` shows what is watched now. The change takes
effect for the next save, not for one already recorded.`

export const filesWatch: Capability = {
  id: "files.watch",
  description: "Watch project files and tell the room what changed.",
  configSchema: z.object({}),
  tools: watchTools,
  promptSection: PROMPT,
  tabTypes: [FILES_TAB_TYPE],
  replay: "recorded",
}


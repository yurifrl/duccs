import type { Tool, ToolResult } from "@duck/contracts"
import { z } from "zod"

import { readMemory, writeMemory } from "./memory"

export const forgetParameters = z
  .object({
    id: z.string().min(1).optional(),
    text: z.string().min(1).optional(),
  })
  .refine((args) => (args.id === undefined) !== (args.text === undefined), {
    message: "give one of `id` or `text`",
  })

/** Drops the facts that match: by id, or by exact text. */
export const forget: Tool = {
  name: "forget",
  description: "Delete a memory, by its id from `list_memories` or by its exact text.",
  parameters: forgetParameters,
  afterCrash: "rerun",
  async execute(args, ctx): Promise<ToolResult> {
    const { id, text } = forgetParameters.parse(args)
    const memory = await readMemory(ctx)

    const kept = memory.entries.filter((entry) =>
      id === undefined ? entry.text !== text : entry.id !== id,
    )
    const dropped = memory.entries.length - kept.length
    if (dropped === 0) return { output: "Nothing matched, so nothing was dropped." }

    await writeMemory(ctx, { duckId: memory.duckId, entries: kept })
    return { output: `Dropped ${dropped} fact${dropped === 1 ? "" : "s"}.` }
  },
}

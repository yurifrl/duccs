import type { Tool, ToolResult } from "@duck/contracts"
import { z } from "zod"

import { readMemory, writeMemory } from "./memory"

export const editMemoryParameters = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
})

/** Rewrites one memory in place, so a fact that changed is not kept beside its old self. */
export const editMemory: Tool = {
  name: "edit_memory",
  description:
    "Rewrite one memory, named by its id from `list_memories`. Use it when a fact changed, " +
    "instead of saving a second memory that contradicts the first.",
  parameters: editMemoryParameters,
  afterCrash: "rerun",
  async execute(args, ctx): Promise<ToolResult> {
    const { id, text } = editMemoryParameters.parse(args)
    const memory = await readMemory(ctx)

    const target = memory.entries.find((entry) => entry.id === id)
    if (target === undefined) return { output: "No memory has that id, so nothing changed." }
    if (target.text === text) return { output: "That memory already says this." }

    await writeMemory(ctx, {
      duckId: memory.duckId,
      entries: memory.entries.map((entry) =>
        entry.id === id ? { ...entry, text, at: Date.now() } : entry,
      ),
    })
    return { output: "Memory updated." }
  },
}

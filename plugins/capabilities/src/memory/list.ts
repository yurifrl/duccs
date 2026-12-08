import type { Tool, ToolResult } from "@duck/contracts"
import { z } from "zod"

import { readMemory } from "./memory"

export const listMemoriesParameters = z.object({})

/** Every memory with its id, which is what `edit_memory` and `forget` name one by. */
export const listMemories: Tool = {
  name: "list_memories",
  description:
    "Show every memory you have saved, each with its id. Call it before `edit_memory` or " +
    "`forget`, which name a memory by that id.",
  parameters: listMemoriesParameters,
  afterCrash: "rerun",
  async execute(_args, ctx): Promise<ToolResult> {
    const { entries } = await readMemory(ctx)
    if (entries.length === 0) return { output: "You have no memories saved." }
    return { output: entries.map((entry) => `${entry.id}: ${entry.text}`).join("\n") }
  },
}

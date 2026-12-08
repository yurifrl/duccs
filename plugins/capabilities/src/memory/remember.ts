import type { Tool, ToolResult } from "@duck/contracts"
import { z } from "zod"

import { readMemory, writeMemory } from "./memory"

export const rememberParameters = z.object({
  text: z.string().min(1),
})

/** One fact a duck keeps: written to `duck-memory/<duckId>`, and written once. */
export const remember: Tool = {
  name: "remember",
  description:
    "Save one new memory: a short fact you will be given again on every later turn. Use it for " +
    "what you would otherwise re-derive: a decision, a name, a rule the person gave you. One " +
    "fact per call.",
  parameters: rememberParameters,
  afterCrash: "rerun",
  async execute(args, ctx): Promise<ToolResult> {
    const { text } = rememberParameters.parse(args)
    const memory = await readMemory(ctx)

    if (memory.entries.some((entry) => entry.text === text)) {
      return { output: "Already remembered." }
    }

    memory.entries.push({ id: crypto.randomUUID(), text, at: Date.now(), source: "learned" })
    await writeMemory(ctx, memory)
    const kept = memory.entries.length
    return { output: `Remembered (${kept} fact${kept === 1 ? "" : "s"} kept).` }
  },
}

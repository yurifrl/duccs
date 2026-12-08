import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { editMemory } from "./edit"
import { forget } from "./forget"
import { listMemories } from "./list"
import { remember } from "./remember"

/** The `memory` capability: facts a duck keeps across compaction and restarts (§3). */
export const memoryCapability: Capability = {
  id: "memory",
  description: "Keep short facts across compaction and restarts.",
  configSchema: z.object({}),
  tools: [remember, listMemories, editMemory, forget],
  promptSection: [
    "You have memories: short facts that outlast this conversation. Every memory you have is",
    "given to you at the start of each turn, under \"What you remember\", so you never need a",
    "tool to recall one. The person can read, add and delete them in your settings.",
    "",
    "- `remember` saves one new memory.",
    "- `list_memories` shows every memory with its id.",
    "- `edit_memory` rewrites one memory by its id. Use it when a fact changed, instead of",
    "  saving a second memory that contradicts the first.",
    "- `forget` deletes one memory, by its id or by its exact text.",
    "",
    "Save what will still matter in a later conversation: a preference the person stated, a",
    "decision, a name, a rule they gave you. Do not save what the room already says or what",
    "only matters to the task in front of you. One fact per memory, in one line.",
  ].join("\n"),
  replay: "real",
}

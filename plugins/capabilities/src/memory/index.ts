import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { forget } from "./forget"
import { remember } from "./remember"

/** The `memory` capability: facts a duck keeps across compaction and restarts (§3). */
export const memoryCapability: Capability = {
  id: "memory",
  description: "Keep short facts across compaction and restarts.",
  configSchema: z.object({}),
  tools: [remember, forget],
  promptSection: [
    "`remember` keeps one short fact for later turns and `forget` drops one. Keep what you would",
    "otherwise re-derive — a decision, a name, a rule the person gave you — not what the room",
    "already says. One fact per call, in one line.",
  ].join("\n"),
  replay: "real",
}

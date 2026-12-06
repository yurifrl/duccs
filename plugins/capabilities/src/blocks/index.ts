import type { Capability } from "@duck/contracts"

import { postBlock } from "./post-block"
import { BLOCKS_PROMPT } from "./prompt"

/** The `blocks` capability: the tool every rendered answer goes through (§3, §5). */
export const blocksCapability: Capability = {
  id: "blocks",
  tools: [postBlock],
  promptSection: BLOCKS_PROMPT,
  replay: "recorded",
}

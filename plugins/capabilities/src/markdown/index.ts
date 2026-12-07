import type { Capability } from "@duck/contracts"
import { z } from "zod"

import { explainWrite } from "./explain-write"
import { MARKDOWN_PROMPT } from "./prompt"

/**
 * The `markdown` capability (§3, §6): one text tab a duck writes for the person to
 * keep beside the chat. The tab type is registered by this plugin's `index.ts`, and
 * its text is the tab document's body (§6 — "markdown: text").
 */
export const markdownCapability: Capability = {
  id: "markdown",
  description: "Write explanations into a markdown tab beside the chat.",
  configSchema: z.object({}),
  tools: [explainWrite],
  promptSection: MARKDOWN_PROMPT,
  replay: "real",
}

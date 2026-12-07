import type { Tool } from "@duck/contracts"
import { z } from "zod"

import { markdownTabOf, writeMarkdownTab } from "./tab"

export const explainWriteParameters = z.object({
  /** The tab's whole text, in markdown. Every call replaces it (§6). */
  text: z.string().min(1),
})

/**
 * `explain_write` (§5, §6): the explainer tab's words. The duck owns one markdown
 * tab, and each call writes the whole text as the next version of the tab
 * document, so the version history is the explanation's history and an older one
 * stays readable.
 */
export const explainWrite: Tool = {
  name: "explain_write",
  description:
    "Write your explainer tab. Send the whole text in markdown; each call makes a new version, " +
    "so write it again in full rather than sending only the new part. The room shows it beside " +
    "the chat, and the person sees it without scrolling the conversation.",
  parameters: explainWriteParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { text } = explainWriteParameters.parse(args)
    const found = await markdownTabOf(ctx)
    if ("refusal" in found) return { output: found.refusal }
    const written = await writeMarkdownTab(ctx, found, text)
    return { output: `wrote "${found.tab.title}" as version ${written.version}` }
  },
}

import { type Capability, MARKDOWN_TAB_TYPE } from "@duck/contracts"
import { PageConfigSchema, pageTitleRule } from "../page-title"

import { explainWrite } from "./explain-write"
import { MARKDOWN_PROMPT } from "./prompt"

/**
 * The `markdown` capability (§3, §6): named pages a duck writes for the person to
 * keep beside the chat. The tab type is registered by this plugin's `index.ts`, and
 * its text is the tab document's body (§6 — "markdown: text").
 */
export const markdownCapability: Capability = {
  id: "markdown",
  description: "Create and edit named markdown pages in this chat.",
  configSchema: PageConfigSchema,
  publicSettings: ["pageTitle"],
  pageTitles: [pageTitleRule(MARKDOWN_TAB_TYPE)],
  tabTypes: [MARKDOWN_TAB_TYPE],
  tools: [explainWrite],
  promptSection: MARKDOWN_PROMPT,
  replay: "real",
}

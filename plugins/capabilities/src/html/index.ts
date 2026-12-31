import { type Capability, HTML_TAB_TYPE } from "@duck/contracts"
import { PageConfigSchema, pageTitleRule } from "../page-title"

import { HTML_PROMPT } from "./prompt"
import { publish } from "./publish"
import { writePage } from "./write-page"

/**
 * The `html` capability (§3, §6): the two ways a duck makes a page — from a folder
 * it built, or from HTML it writes. The tab type and the view come from the
 * `render-html` plugin, which owns the renderer both halves belong to.
 */
export const htmlCapability: Capability = {
  id: "html",
  description: "Publish named HTML pages or show inline previews.",
  configSchema: PageConfigSchema,
  publicSettings: ["pageTitle"],
  pageTitles: [pageTitleRule(HTML_TAB_TYPE)],
  tabTypes: [HTML_TAB_TYPE],
  tools: [publish, writePage],
  promptSection: HTML_PROMPT,
  replay: "recorded",
}

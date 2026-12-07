import type { Capability } from "@duck/contracts"

import { type DocCache, createDocCache } from "./cache"
import { DocsCapabilityConfigSchema } from "./config"
import { createDocsFetch } from "./fetch"
import { docsPrompt } from "./prompt"
import { createDocsQuote } from "./quote"

/**
 * The `docs` capability, over a cache the caller supplies (§3, §5). The cache keeps its pages in
 * the plugin's `services.state`, so the page a duck read a moment ago is still warm for the next
 * turn and across a restart; a test supplies a fake fetch and a fake clock.
 */
export function createDocsCapability(cache: DocCache): Capability {
  return {
    id: "docs",
    description: "Read and quote the documentation its config names.",
    configSchema: DocsCapabilityConfigSchema,
    tools: [createDocsFetch(cache), createDocsQuote()],
    promptSection: docsPrompt,
    // A page is network, not a recording: replaying a stale copy of a page as if it were read now
    // would put words in a citation that the page may no longer say (§5).
    replay: "real",
  }
}

/** The capability the app ships, reading the real network through a cache of its own. */
export const docsCapability: Capability = createDocsCapability(createDocCache())

/** The config schema, exported here so a caller naming the capability gets both in one import. */
export { DocsCapabilityConfigSchema }
export type { DocsCapabilityConfig } from "./config"
export { type DocCacheOptions, createDocCache } from "./cache"
export { htmlToText } from "./html-to-text"

import type { Capability } from "@duck/contracts"

import { WebsiteCapabilityConfigSchema } from "./config"
import { type FetchText, fetchText } from "./site"
import { createShowPage } from "./show-page"
import { createSitePages } from "./site-pages"

/**
 * The `website` capability's prompt section (§3). The duck's config names its site
 * and pages, but a prompt section is the same text for every duck, so the pages are
 * not in it: the model asks `site_pages` for them instead of reading a list that
 * could not be this duck's.
 */
export const WEBSITE_PROMPT = [
  "You know one website, the one your config names. `site_pages` lists its pages with their",
  "titles — call it before you guess a path. `show_page` puts one of those pages in the room as a",
  "frame, or quotes it when the config says that page reads as text. Nothing else on the web is",
  "yours to show: a path off your own site is refused, and an address you invent will not resolve.",
].join("\n")

/** One `website` capability per fetch, so a test can hand the tools a sitemap and no network. */
export function createWebsiteCapability(read: FetchText): Capability {
  return {
    id: "website",
    description: "Know one website: its page list, and showing its pages.",
    configSchema: WebsiteCapabilityConfigSchema,
    tools: [createSitePages(read), createShowPage(read)],
    promptSection: WEBSITE_PROMPT,
    replay: "recorded",
  }
}

/** The capability the app ships, reading the real network. */
export const websiteCapability: Capability = createWebsiteCapability(fetchText)

/** The config schema, exported here so a caller naming the capability gets both in one import. */
export { WebsiteCapabilityConfigSchema }
export type { WebsiteCapabilityConfig } from "./config"

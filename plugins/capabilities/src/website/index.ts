import { type Capability, HTML_TAB_TYPE } from "@duck/contracts"

import { pageTitleRule } from "../page-title"
import { WebsiteCapabilityConfigSchema } from "./config"
import { type FetchText, fetchText } from "./site"
import { createShowPage } from "./show-page"
import { createSitePages } from "./site-pages"

/** What every duck with the capability is told, whatever site it knows (§3). */
export const WEBSITE_PROMPT = [
  "You know one website. `show_page` puts one of its pages in the room as a frame, in the message",
  "or as a named page with placement tab and a title. A path off your own site is refused,",
  "and an address you invent will not resolve.",
].join("\n")

/**
 * The `website` capability's prompt section (§3), written from the duck's own config: its site and
 * the pages it was given by name, so it can show one of those without looking anything up, and
 * `site_pages` for the rest of the site.
 */
export function websitePrompt(config: unknown): string {
  const parsed = WebsiteCapabilityConfigSchema.safeParse(config)
  if (!parsed.success) return `${WEBSITE_PROMPT}\n\nYour website config is not valid yet, so you have no site to show: say so.`
  const pages = Object.entries(parsed.data.pages ?? {})
  const known =
    pages.length === 0
      ? "You were given no pages by name: call `site_pages` to list the site's pages before you choose a path."
      : [
          "Pages you were given by name (path — what it is); show one of these directly when it fits:",
          ...pages.map(([path, title]) => `- ${path} — ${title}`),
          "For any other page, call `site_pages` to list the site's pages before you choose a path.",
        ].join("\n")
  return `${WEBSITE_PROMPT}\n\nYour site: ${parsed.data.site}\n${known}`
}

/** One `website` capability per fetch, so a test can hand the tools a sitemap and no network. */
export function createWebsiteCapability(read: FetchText): Capability {
  return {
    id: "website",
    description: "Know one website: its page list, and showing its pages.",
    configSchema: WebsiteCapabilityConfigSchema,
    pageTitles: [pageTitleRule(HTML_TAB_TYPE)],
    tabTypes: [HTML_TAB_TYPE],
    tools: [createSitePages(read), createShowPage(read)],
    promptSection: websitePrompt,
    replay: "recorded",
  }
}

/** The capability the app ships, reading the real network. */
export const websiteCapability: Capability = createWebsiteCapability(fetchText)

/** The config schema, exported here so a caller naming the capability gets both in one import. */
export { WebsiteCapabilityConfigSchema }
export type { WebsiteCapabilityConfig } from "./config"

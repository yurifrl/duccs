import { fetchPage } from "../page-fetch"
import type { WebsiteCapabilityConfig } from "./config"

/** A page the site lists: where it is, and what the sitemap or the config calls it. */
export interface SitePage {
  path: string
  title: string
}

/** The one thing a site tool needs from the network, so a test can hand it a page. */
export type FetchText = (url: string) => Promise<string>

/** The real network, under the page policy every read tool shares, as the tools use it (§11). */
export const fetchText: FetchText = async (url) => {
  const response = await fetchPage(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`)
  return await response.text()
}

/** A page's absolute address: the site with the path resolved against it (§3). */
export function pageAddress(site: string, path: string): string {
  return new URL(path, site.endsWith("/") ? site : `${site}/`).toString()
}

/** A name for a page path when nothing better is known: its last segment, in words. */
export function titleOfPath(path: string): string {
  const last = path.replace(/\/+$/, "").split("/").at(-1) ?? path
  const words = last.replace(/\.(html?|md)$/, "").replace(/[-_]+/g, " ").trim()
  return words.length === 0 ? path : words
}

/**
 * Every page a site lists (§3): the sitemap's own addresses, plus the pages the
 * config names — a sitemap alone has no titles, so the config's names win and a
 * path it does not describe is labelled from the path. The sitemap defaults to the
 * site's `/sitemap.xml`; a site without one lists only the config's pages.
 */
export async function sitePagesOf(
  config: WebsiteCapabilityConfig,
  read: FetchText,
): Promise<SitePage[]> {
  const listed = new Map<string, string>()
  for (const [path, title] of Object.entries(config.pages ?? {})) {
    listed.set(path.startsWith("/") ? path : `/${path}`, title)
  }

  const sitemap = config.sitemap ?? pageAddress(config.site, "/sitemap.xml")
  let xml = ""
  try {
    xml = await read(sitemap)
  } catch {
    // No sitemap is not a failure while the config names pages of its own (§3).
  }

  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const address = new URL(match[1] ?? "", config.site)
    const path = address.pathname
    if (!listed.has(path)) listed.set(path, titleOfPath(path))
  }

  return [...listed]
    .map(([path, title]) => ({ path, title }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

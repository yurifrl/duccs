import type { Tool } from "@duck/contracts"
import { z } from "zod"

import { websiteConfigOf } from "./config"
import { type FetchText, type SitePage, sitePagesOf } from "./site"

export const sitePagesParameters = z.object({})

/** What one duck's site listed, under the config it was listed from (§3). */
interface ListedPages {
  key: string
  pages: SitePage[]
}

/**
 * `site_pages` (§3): the pages the duck's site lists, as `path — title` lines the
 * model can pick from. The sitemap is read through the fetch the capability was
 * built with, so a test hands it a sitemap and no network is touched. The list is
 * kept per duck in this plugin's own store and read again only when the duck's
 * config changes: a page list is the site's, and asking twice in one turn would
 * be the same answer.
 */
export function createSitePages(read: FetchText): Tool {
  return {
    name: "site_pages",
    description:
      "List the pages of the website this duck knows: each path, and the title the site or the " +
      "duck's config gives it. Call it before show_page when you do not know the path.",
    parameters: sitePagesParameters,
    afterCrash: "rerun",
    async execute(_args, ctx) {
      const config = websiteConfigOf(ctx)
      const key = JSON.stringify(config)
      const slot = `site-pages/${ctx.roomId}/${ctx.duckId}`
      const held = await ctx.services.state.get<ListedPages>(slot)
      const pages = held?.key === key ? held.pages : await sitePagesOf(config, read)
      if (held?.key !== key) await ctx.services.state.set(slot, { key, pages })
      if (pages.length === 0) {
        return { output: `${config.site} lists no pages, and the duck's config names none.` }
      }
      const lines = pages.map((page) => `${page.path} — ${page.title}`)
      const first = `${config.site} has ${pages.length} page${pages.length === 1 ? "" : "s"}:`
      return { output: [first, ...lines].join("\n") }
    },
  }
}

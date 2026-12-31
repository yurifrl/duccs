import type { Tool } from "@duck/contracts"
import { z } from "zod"

import { newPageTitle } from "../page-title"
import { surfacePart, writeSurface } from "../html/surface"
import { websiteConfigOf } from "./config"
import { type FetchText, pageAddress, titleOfPath } from "./site"

export const showPageParameters = z.object({
  /** The page's path on the duck's site, such as `/docs/walk`. */
  path: z.string().min(1),
  /** What the frame calls the page; the site's own name for it when left out. */
  title: z.string().trim().min(1).optional(),
  /** Where it is shown: in this message (the default) or in the duck's HTML tab. */
  placement: z.enum(["inline", "tab"]).optional(),
})

/** A page read as text rather than framed keeps this much of its own words (§3). */
const QUOTE_CHARS = 1500

/**
 * `show_page` (§3): one page of the site this duck knows, in a frame in the message
 * or in its HTML tab. A path that resolves off the configured site is refused, so
 * the capability shows a site and not the open web. A path the config's
 * `embedPattern` names is read as text instead — the site's own page kept as a
 * quote, which is what a citation needs.
 *
 * The frame is a site surface (§6): it carries the address and the origin the
 * client's policy allows, and no bytes, so the page is drawn where it lives and
 * the client needs no second read.
 */
export function createShowPage(read: FetchText): Tool {
  return {
    name: "show_page",
    description:
      "Show one page of the website this duck knows, in this message or in your HTML tab. Give " +
      "the page's path; the address comes from the duck's site. A page the config marks as text " +
      "is quoted instead of framed.",
    parameters: showPageParameters,
    afterCrash: "rerun",
    async execute(args, ctx) {
      const { path, title, placement } = showPageParameters.parse(args)
      const config = websiteConfigOf(ctx)
      const url = pageAddress(config.site, path)
      const origin = new URL(config.site).origin
      if (new URL(url).origin !== origin) {
        return {
          output: `"${path}" is not on ${config.site}; show_page shows this duck's own site only.`,
        }
      }

      if (config.embedPattern !== undefined && new RegExp(config.embedPattern).test(path)) {
        return { output: await quote(read, url) }
      }

      const name = placement === "tab"
        ? newPageTitle(ctx, "website", title)
        : { title: title ?? titleOfPath(path) }
      if (!name) return { output: "Give the new page a title." }
      const written = await writeSurface(ctx, {
        renderer: "html",
        placement: placement ?? "inline",
        ...name,
        source: null,
        frame: { url, allow: origin },
      })
      return {
        output: `showed ${url} as ${written.surfaceId} v${written.version}`,
        part: surfacePart(written),
      }
    },
  }
}

/** The page's own words, flattened and shortened, with the address it came from (§3). */
async function quote(read: FetchText, url: string): Promise<string> {
  const html = await read(url)
  const text = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  const shown = text.slice(0, QUOTE_CHARS)
  const rest = text.length > shown.length ? ` … ${text.length - shown.length} more characters` : ""
  return `${url}\n\n"${shown}${rest}"`
}

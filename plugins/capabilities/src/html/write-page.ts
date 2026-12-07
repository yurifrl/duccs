import { PAGE_ENTRY, type Tool } from "@duck/contracts"
import { z } from "zod"

import { refused } from "./refused"
import { surfacePart, writeSurface } from "./surface"
import { refuseOversize, titleOf } from "./work"

export const writePageParameters = z.object({
  /** The page's HTML, as the model wrote it. */
  html: z.string(),
  /** `inline` puts the page in this message; `tab` puts it in the duck's HTML tab. */
  placement: z.enum(["inline", "tab"]).optional(),
  /** The surface's title; the page's own `<title>` when left out. */
  title: z.string().optional(),
})

/**
 * `write_page` (§5, §6): the same surface a published folder makes, from text the
 * call carries, so a duck that has no folder yet can still show a page. It is the
 * one page tool that needs no mount, and it refuses an empty page rather than
 * publishing a blank frame.
 */
export const writePage: Tool = {
  name: "write_page",
  description:
    "Show one HTML page in this message or in your HTML tab, from the HTML text itself. " +
    "Use it when the page is small enough to write here; use publish for a folder in /work.",
  parameters: writePageParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { html, placement = "inline", title } = writePageParameters.parse(args)
    if (html.trim().length === 0) {
      return { output: "write_page needs the page's HTML; this one is empty." }
    }
    try {
      refuseOversize(PAGE_ENTRY, new TextEncoder().encode(html).length)
      const files = { [PAGE_ENTRY]: html }
      const written = await writeSurface(ctx, {
        renderer: "html",
        placement,
        title: title ?? titleOf(files),
        source: files,
        files,
      })
      return {
        output: `wrote the page as ${written.surfaceId} v${written.version}`,
        part: surfacePart(written),
      }
    } catch (error) {
      return refused(error)
    }
  },
}

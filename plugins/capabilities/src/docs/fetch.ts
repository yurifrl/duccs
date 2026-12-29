import { MAX_TOOL_LIST_ENTRIES, MAX_TOOL_OUTPUT_BYTES, type Tool } from "@duck/contracts"
import { z } from "zod"

import { bounded } from "../output"
import type { DocCache, FetchedDoc } from "./cache"
import { docsConfig, docsRefusal } from "./config"

export const docsFetchParameters = z.object({
  /** The page's absolute address, under one of the duck's documentation sources. */
  url: z.string(),
})

/**
 * `docs_fetch`: read one page of configured documentation and hand back its words (§3, §5). It
 * returns text rather than a frame because the duck reads it to reason and quote, and reading is
 * the one place a page's text is kept — which is why this is not `show_html`.
 */
export function createDocsFetch(cache: DocCache): Tool {
  return {
    name: "docs_fetch",
    description:
      "Read a page on one of this duck's configured documentation sites and return its text. Read the page before you rely on it, then pass the sentence you mean to stand behind to docs_quote. An address ending in #section reads from that section; a page too long for one read lists its sections.",
    parameters: docsFetchParameters,
    afterCrash: "rerun",
    async execute(args, ctx) {
      const { url } = docsFetchParameters.parse(args)
      const refusal = docsRefusal(docsConfig(ctx.config).sources, url)
      if (refusal !== undefined) return { output: refusal }

      // One page is read once, whichever of its sections is asked for.
      const [address = url, section] = url.split("#")
      const read = await cache.read(address, ctx.services.state)
      if ("error" in read) return { output: read.error }

      return { output: bounded(render(read.page, url, section)) }
    },
  }
}

/** A page as the duck reads it, from the section its address names. */
function render({ title, text, sections = [] }: FetchedDoc, url: string, section?: string): string {
  // The heading and address first: the model quotes from what follows and cites what leads.
  const head = [title === undefined ? url : `${title} — ${url}`]
  const from = section ? sections.find(({ id }) => id === decodeURIComponent(section))?.at : 0
  if (from === undefined) head.push(`There is no section #${section} here; this is the page from its start.`)
  const body = text.slice(from ?? 0)
  // A page longer than one read says where else to start, ahead of the words so the cut keeps it.
  if (sections.length > 0 && Buffer.byteLength(body, "utf8") > MAX_TOOL_OUTPUT_BYTES) {
    const names = sections.slice(0, MAX_TOOL_LIST_ENTRIES).map(({ id }) => `#${id}`)
    head.push(`Too long for one read. Fetch the address with one of these to read from there: ${names.join(" ")}`)
  }
  return `${head.join("\n")}\n\n${body}`
}

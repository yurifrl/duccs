import type { Tool } from "@duck/contracts"
import { z } from "zod"

import { bounded } from "../output"
import type { DocCache } from "./cache"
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
      "Read a page on one of this duck's configured documentation sites and return its text. Read the page before you rely on it, then pass the sentence you mean to stand behind to docs_quote.",
    parameters: docsFetchParameters,
    afterCrash: "rerun",
    async execute(args, ctx) {
      const { url } = docsFetchParameters.parse(args)
      const refusal = docsRefusal(docsConfig(ctx.config).sources, url)
      if (refusal !== undefined) return { output: refusal }

      const read = await cache.read(url, ctx.services.state)
      if ("error" in read) return { output: read.error }

      const { title, text } = read.page
      // The heading and address first: the model quotes from what follows and cites what leads.
      return { output: bounded(`${title === undefined ? url : `${title} — ${url}`}\n\n${text}`) }
    },
  }
}

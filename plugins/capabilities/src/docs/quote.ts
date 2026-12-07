import { SourceBlockSchema, type MessagePart, type Tool } from "@duck/contracts"
import { z } from "zod"

import { docsConfig, docsRefusal } from "./config"

export const docsQuoteParameters = z.object({
  /** The page the sentence came from, under one of the duck's documentation sources. */
  url: z.string(),
  /** The sentence exactly as the page wrote it; quotation marks around a paraphrase are a lie. */
  quote: z.string().min(1),
  /**
   * The line the source block prints beside the address: the doc set, version or section the
   * quote belongs to (§6). Optional, because most pages say where they are themselves.
   */
  config: z.string().optional(),
})

/**
 * `docs_quote`: turn a sentence the duck read into a source block the room can check (§5, §6). The
 * block is the citation — domain, address, quote — and the tool does not re-read the page: the
 * duck just read it with `docs_fetch`, and a second read would only charge the turn for it.
 */
export function createDocsQuote(): Tool {
  return {
    name: "docs_quote",
    description:
      "Cite a sentence from a documentation page: the room shows it as a source block with the address it came from. Read the page with docs_fetch first, and quote the words exactly as they appear.",
    parameters: docsQuoteParameters,
    afterCrash: "rerun",
    async execute(args, ctx) {
      const { url, quote, config } = docsQuoteParameters.parse(args)
      const refusal = docsRefusal(docsConfig(ctx.config).sources, url)
      if (refusal !== undefined) return { output: refusal }

      // `docsRefusal` already refused what is not a web address, so this parse cannot throw.
      const address = new URL(url)
      const part: MessagePart = SourceBlockSchema.parse({
        type: "data-source",
        data: {
          domain: address.host,
          // The route labels the block beside the host; a site's front page has none worth printing.
          ...(address.pathname === "/" ? {} : { path: address.pathname }),
          url,
          quote,
          ...(config === undefined ? {} : { foot: config }),
        },
      })
      return { output: `cited ${url}`, part }
    },
  }
}

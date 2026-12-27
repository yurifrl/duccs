import type { ToolContext } from "@duck/contracts"
import { z } from "zod"
import { WebAddressSchema } from "../page-fetch"
import { PageConfigSchema } from "../page-title"

/**
 * The `website` capability's config (§3): the site the duck knows, the pages it
 * may open by name, where its sitemap is, and which of them read without a frame.
 * The config is data on the duck's spec, so a duck that knows a site is an
 * ordinary duck with this capability switched on and filled in.
 */
export const WebsiteCapabilityConfigSchema = PageConfigSchema.extend({
  /** The site's own address, `https://…`; every page path resolves against it. */
  site: WebAddressSchema,
  /** Pages the duck may name, path to title. */
  pages: z.record(z.string(), z.string()).optional(),
  /** The sitemap that lists every page; the site's own `/sitemap.xml` when absent. */
  sitemap: WebAddressSchema.optional(),
  /** The paths that read as text instead of a frame, such as a docs page. */
  embedPattern: z.string().min(1).optional(),
})
export type WebsiteCapabilityConfig = z.infer<typeof WebsiteCapabilityConfigSchema>

/**
 * The site this call's duck was given (§3). The host hands a tool the config of
 * the capability it belongs to, so the tool reads it there — and refuses a duck
 * that has the capability but no site, rather than guessing one.
 */
export function websiteConfigOf(ctx: ToolContext): WebsiteCapabilityConfig {
  if (ctx.config === undefined) {
    throw new Error("this duck has no website capability, so it knows no site to show.")
  }
  const parsed = WebsiteCapabilityConfigSchema.safeParse(ctx.config)
  if (!parsed.success) {
    // The duck sheet builds this config from the schema, so a bad one is a hand-edited spec: say
    // which field is wrong in words a person can act on, instead of a validation dump.
    const where = parsed.error.issues.map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`)
    throw new Error(`this duck's website config is not valid (${where.join("; ")}).`)
  }
  return parsed.data
}

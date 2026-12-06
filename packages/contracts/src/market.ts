import { z } from "zod"

import { DuckSpecSchema } from "./duck"

/** The three kinds a catalog lists (§9). */
export const MARKET_ENTRY_KINDS = ["skill", "duck", "plugin"] as const
export const MarketEntryKindSchema = z.enum(MARKET_ENTRY_KINDS)
export type MarketEntryKind = z.infer<typeof MarketEntryKindSchema>

/** How prominent a source's curation makes an entry (§9). */
export const MARKET_TIERS = ["featured", "verified", "community"] as const
export const MarketTierSchema = z.enum(MARKET_TIERS)
export type MarketTier = z.infer<typeof MarketTierSchema>

/** What the market frames for an entry: a committed page or image, relative to the pinned commit (§9). */
export const PreviewSchema = z.object({
  source: z.enum(["page", "image"]),
  path: z.string().min(1),
  caption: z.string().optional(),
})
export type Preview = z.infer<typeof PreviewSchema>

/** Where an entry's source lives; `ref` is a pinned commit (§9). */
export const MarketEntrySourceSchema = z.object({
  git: z.string().min(1),
  ref: z.string().min(1),
  path: z.string().min(1).optional(),
})
export type MarketEntrySource = z.infer<typeof MarketEntrySourceSchema>

/** The shelf block a featured entry carries (§9). */
export const FeaturedSchema = z.object({
  rank: z.number().int().nonnegative(),
  blurb: z.string(),
  preview: PreviewSchema,
})
export type Featured = z.infer<typeof FeaturedSchema>

/**
 * One catalog row (§9). Nothing here is code: the entry points at where code
 * lives. `featured` is required when the tier is featured and refused
 * otherwise, because the tier is one fact, not three.
 */
export const MarketEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: MarketEntryKindSchema,
    name: z.string().min(1),
    tagline: z.string(),
    description: z.string(),
    author: z.string(),
    license: z.string(),
    tags: z.array(z.string()),
    source: MarketEntrySourceSchema,
    tier: MarketTierSchema,
    featured: FeaturedSchema.optional(),
    /** Skills only: the duck the skill starts you with (§9). */
    starterDuck: DuckSpecSchema.optional(),
  })
  .superRefine((entry, ctx) => {
    if (entry.tier === "featured" && entry.featured === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["featured"],
        message: "a featured entry carries its featured block",
      })
    }
    if (entry.tier !== "featured" && entry.featured !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["featured"],
        message: "only a featured entry carries a featured block",
      })
    }
    if (entry.starterDuck !== undefined && entry.kind !== "skill") {
      ctx.addIssue({
        code: "custom",
        path: ["starterDuck"],
        message: "only a skill carries a starter duck",
      })
    }
  })
export type MarketEntry = z.infer<typeof MarketEntrySchema>

/** What installing an entry needs, found by inspecting the fetched source (§9). */
export const InstallReportSchema = z.object({
  entryId: z.string().min(1),
  commit: z.string().min(1),
  /** The install-time inspection's finding; the catalog never repeats it. */
  needs: z.array(z.string()),
  ok: z.boolean(),
})
export type InstallReport = z.infer<typeof InstallReportSchema>

/** A marketplace source: a folder or repository of entries, registered by a plugin (§9). */
export interface MarketSource {
  id: string
  /** The rows this source lists. */
  list(): Promise<MarketEntry[]>
  /** One entry, fetched from the pinned commit. */
  inspect(entryId: string): Promise<MarketEntry>
  /** Installs at the pinned commit and reports what the source needed. */
  install(entryId: string, commit: string): Promise<InstallReport>
}

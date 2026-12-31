import { z } from "zod"

import {
  DuckDefinitionSchema, duckFromDefinition, DuckInstallIdSchema, DuckInstallSpecSchema, type DuckSpec, DuckSpecSchema,
} from "./duck"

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

/**
 * What the catalog is filtered by (§9): one kind, a query, or both. `market.list`
 * carries it as it stands, so the interface and a source read one shape.
 */
export const MarketQuerySchema = z.object({
  kind: MarketEntryKindSchema.optional(),
  query: z.string().optional(),
})
export type MarketQuery = z.infer<typeof MarketQuerySchema>

/**
 * What an install names (§9): a catalog row, or the link a person pasted, which
 * resolves to a row by fetching it. One of the two, never both.
 */
const byEntry = z.strictObject({ entryId: z.string().min(1) })
const byLink = z.strictObject({ source: z.string().min(1) })
export const ExpectedDuckVersionSchema = z.number().int().nonnegative()

/** Duck imports always name a base. Other installs default to create-only. */
export const DuckImportSchema = z.union([
  byEntry.extend({ expectedVersion: ExpectedDuckVersionSchema }),
  byLink.extend({ expectedVersion: ExpectedDuckVersionSchema }),
])
export const MarketTargetSchema = z.union([
  byEntry.extend({ expectedVersion: ExpectedDuckVersionSchema.optional(), expectedCommit: z.string().trim().min(1).optional() }),
  byLink.extend({ expectedVersion: ExpectedDuckVersionSchema.optional() }),
])
export type MarketTarget = z.infer<typeof MarketTargetSchema>

/**
 * The fields an inspection carries (§9): the kind, the name, the commit it
 * resolved to, what installing it needs, and — for a duck — the document it
 * lands as. Install-time inspection is authoritative; nothing in the catalog
 * repeats it.
 */
const MarketInspectionFields = {
  kind: MarketEntryKindSchema,
  name: z.string().min(1),
  /** The catalog row, when the target named one; absent for a link (§9). */
  entryId: z.string().min(1).optional(),
  /** The pinned commit the source resolved to. */
  commit: z.string().min(1),
  /** A source can commit the exact reviewed catalog revision. */
  reviewable: z.boolean().optional(),
  /** What this catalog ID currently owns, absent on first install. */
  installedCommit: z.string().min(1).optional(),
  /** The duck or starter duck whose live version must be checked. */
  duckId: DuckInstallIdSchema.optional(),
  /** What installing it needs, found while inspecting it (§9). */
  needs: z.array(z.string()),
  /**
   * The duck's own definition, when the entry is a duck (§9): the document an
   * install commits, so looking at a duck and adding it read one shape.
   */
  spec: DuckSpecSchema.optional(),
}

/** A spec is a duck's document, so an inspection of any other kind carrying one is refused (§9). */
function specOnDuckOnly(
  inspected: { kind: MarketEntryKind; spec?: DuckSpec },
  ctx: z.RefinementCtx,
): void {
  if (inspected.spec === undefined || inspected.kind === "duck") return
  ctx.addIssue({ code: "custom", path: ["spec"], message: "only a duck carries its spec" })
}

export const MarketInspectionSchema = z.object(MarketInspectionFields).superRefine(specOnDuckOnly)
export type MarketInspection = z.infer<typeof MarketInspectionSchema>

/**
 * What `market.install` and `market.update` answer (§9): the inspection that
 * preceded them, whether it landed, and the commit it replaced.
 */
export const InstallReportSchema = z
  .object({
    ...MarketInspectionFields,
    ok: z.boolean(),
    /** The commit the update replaced; absent on a first install (§9). */
    previousCommit: z.string().min(1).optional(),
  })
  .superRefine(specOnDuckOnly)
export type InstallReport = z.infer<typeof InstallReportSchema>

/**
 * One installed skill (§7, §9): the document behind `/skills/<name>`. Its
 * `SKILL.md` is written from `name` and `description`, so a skill made in the app
 * and one installed from a catalog are the same folder.
 */
export const InstalledSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  /** The folder the duck reaches at `/skills/<name>`. */
  path: z.string().min(1),
  /** Where it came from, when it was installed rather than written here (§9). */
  source: MarketEntrySourceSchema.optional(),
  /** The pinned commit it was installed at (§9). */
  commit: z.string().min(1).optional(),
  installedAt: z.number().int().nonnegative(),
})
export type InstalledSkill = z.infer<typeof InstalledSkillSchema>

/** One installed plugin (§2, §9): the folder the host loads and whether it is on. */
export const InstalledPluginSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  /** The folder the host resolves the manifest against (§2). */
  path: z.string().min(1),
  source: MarketEntrySourceSchema.optional(),
  commit: z.string().min(1).optional(),
  installedAt: z.number().int().nonnegative(),
  /** A disabled plugin stays installed and registers nothing (§9). */
  enabled: z.boolean(),
})
export type InstalledPlugin = z.infer<typeof InstalledPluginSchema>

/** The cached catalog (§9): the rows one source listed, at the commit it read them from. */
export const MarketCatalogSchema = z.object({
  commit: z.string().min(1),
  entries: z.array(MarketEntrySchema),
  at: z.number().int().nonnegative(),
})
export type MarketCatalog = z.infer<typeof MarketCatalogSchema>

/**
 * The marketplace fields a duck entry carries (§9), which a duck's own spec does
 * not: the five a catalog row shows, plus its tier and its featured block.
 */
export const DuckEntryDraftSchema = z.object({
  name: z.string().min(1),
  tagline: z.string(),
  description: z.string(),
  author: z.string(),
  license: z.string(),
  tags: z.array(z.string()),
  tier: MarketTierSchema.default("community"),
  featured: FeaturedSchema.optional(),
})
export type DuckEntryDraft = z.infer<typeof DuckEntryDraftSchema>

/**
 * What `duck.export` answers (§9): the spec, which is the same shape a `duck`
 * entry carries, and the entry fields a catalog adds around it.
 */
export const DuckExportSchema = z.object({
  spec: DuckSpecSchema,
  entry: DuckEntryDraftSchema,
})
export type DuckExport = z.infer<typeof DuckExportSchema>

/** Optional card fields shared by native definition files and the folder catalog. */
export const MarketBlockSchema = DuckEntryDraftSchema.pick({
  tagline: true, author: true, license: true, tags: true,
}).partial().strict()

export const DuckFileSchema = DuckDefinitionSchema.extend({
  kind: z.literal("duck").optional(),
  market: MarketBlockSchema.nullish(),
  addOnFirstStart: z.boolean().optional(),
})

/** Both editors and the CLI import a personal copy. Only the host can install a bundled duck. */
export function duckForImport(input: unknown, fallbackId = ""): DuckSpec {
  if (typeof input === "object" && input !== null && ("spec" in input || "origin" in input)) {
    const spec = "spec" in input ? DuckExportSchema.parse(input).spec : DuckSpecSchema.strict().parse(input)
    const { bundled: _bundled, ...personal } = spec
    return DuckInstallSpecSchema.parse({ ...personal, origin: "custom" })
  }
  const { kind, market, addOnFirstStart, ...definition } = DuckFileSchema.parse(input)
  const id = DuckInstallIdSchema.parse(definition.id ?? fallbackId)
  return DuckInstallSpecSchema.parse(duckFromDefinition(definition, id, "custom"))
}

/**
 * Both forms of `get duck` carry the version that a later CLI apply must check.
 * A browser import uses only the validated personal definition to start a new draft.
 */
export function readDuckDefinition(input: unknown, fallbackId = ""): { spec: DuckSpec; version?: number } {
  const body = typeof input === "object" && input !== null && "ok" in input && input.ok === true && "payload" in input
    ? input.payload
    : input
  if (typeof body === "object" && body !== null && "version" in body && "spec" in body) {
    return { spec: duckForImport(body.spec), version: ExpectedDuckVersionSchema.parse(body.version) }
  }
  // Both clients pass the file stem. reviewer.duck.yaml and reviewer.yaml share an ID.
  return { spec: duckForImport(body, fallbackId.replace(/\.duck$/i, "")) }
}

export interface MarketSource {
  /** The source's id: the key the host registers it under (§2, §9). */
  id: string
  /**
   * A source answers the five `market.*` commands the host dispatches to it.
   * The commands that act on a duck rather than a catalog — `duck.export`,
   * `duck.import`, `skill.create`, `skill.list` — the registering plugin
   * answers itself through `CoreServices.commands`, so a source holds no
   * command table of its own.
   */
  /** The rows this source lists, filtered as the query asks (§9). */
  list(query?: MarketQuery): Promise<MarketEntry[]>
  /** What a row or a pasted link would install, read from the fetched source (§9). */
  inspect(target: MarketTarget): Promise<MarketInspection>
  /** Installs at the resolved commit and reports what the source needed (§9). */
  install(target: MarketTarget): Promise<InstallReport>
  /** Removes what an install put in place; the documents that named it go too (§9). */
  uninstall(entryId: string, expectedCommit?: string): Promise<void>
  /** Re-fetches a pinned source and installs what moved since (§9). */
  update(entryId: string, expectedVersion?: number, expectedCommit?: string): Promise<InstallReport>
}

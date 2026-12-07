import { readFileSync } from "node:fs"
import { isAbsolute, join, resolve } from "node:path"

import { type MarketEntry, MarketEntrySchema, type MarketQuery } from "@duck/contracts"
import { z } from "zod"

const CatalogFileSchema = z.object({ entries: z.array(MarketEntrySchema) })

/** The plugin's own folder: what it ships as data sits beside its code (§9). */
const PLUGIN_DIR = resolve(import.meta.dir, "..")

/**
 * The catalog this build ships (§9): rows that point at the folders beside
 * this file, never at a copy of them. A row names its source relative to the
 * plugin, so the same file resolves wherever the plugin is installed; nothing
 * is fetched to read it.
 */
export function readShippedCatalog(file = join(PLUGIN_DIR, "catalog.json")): MarketEntry[] {
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
  const catalog = CatalogFileSchema.safeParse(parsed)
  if (!catalog.success) throw new Error(`${file} is not a market catalog`)
  return catalog.data.entries.map(anchored)
}

/** A row's source folder, resolved against the plugin: an address is left as it is (§9). */
function anchored(entry: MarketEntry): MarketEntry {
  const git = entry.source.git
  if (isAbsolute(git) || isAddress(git)) return entry
  return { ...entry, source: { ...entry.source, git: join(PLUGIN_DIR, git) } }
}

function isAddress(git: string): boolean {
  return /^[a-z+]+:\/\//i.test(git) || /^[\w.-]+@[\w.-]+:/.test(git)
}

/**
 * The rows one query leaves, in catalog order (§9): a kind when the query names
 * one, and a word that appears in an entry's name, tagline, description or tags.
 */
export function filterCatalog(
  entries: readonly MarketEntry[],
  query: MarketQuery | undefined,
): MarketEntry[] {
  const words = (query?.query ?? "").trim().toLowerCase()
  return entries.filter((entry) => {
    if (query?.kind !== undefined && entry.kind !== query.kind) return false
    if (words === "") return true
    const haystack = [entry.name, entry.tagline, entry.description, ...entry.tags]
      .join("\n")
      .toLowerCase()
    return haystack.includes(words)
  })
}

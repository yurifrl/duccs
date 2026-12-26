import { existsSync } from "node:fs"

import type {
  InstallReport,
  MarketEntry,
  MarketEntryKind,
  MarketEntrySource,
  MarketQuery,
  MarketSource,
  MarketTarget,
} from "@duck/contracts"

import { fetchSource, fetchTree, insideTree } from "./cache"
import { filterCatalog } from "./catalog"
import { inspectEntry, readSkill, readSpec, specOf } from "./inspect"
import { linkIdentity, parseLink, pickKind } from "./link"
import { publishPreview } from "./preview"
import { createRecords } from "./records"
import type { InstallHost } from "./install"
import { installEntry, installUpdate, uninstallEntry } from "./install"

/**
 * The catalogue this build ships and the seam every row and every pasted
 * address installs through (§9). A row is a pointer at a pinned commit; what an
 * install needs is read from the tree that commit holds, never from the row.
 */
export interface CatalogSourceOptions {
  /** The host seams an install writes through (§9). */
  host: InstallHost
  /** The catalog's rows, already pointing at the tree that ships beside the plugin. */
  entries: MarketEntry[]
  /** Where fetched trees are cached; the layout's market folder (§9). */
  marketDir: string
}

/** What a target resolved to: the row to install, the tree, and the link when one was pasted. */
interface Resolved {
  entry: MarketEntry
  dir: string
  commit: string
  link?: string
}

export function createCatalogSource(options: CatalogSourceOptions): MarketSource {
  /** The previews already published this run, so a second `market.list` serves nothing twice. */
  const framed = new Set<string>()

  async function resolve(target: MarketTarget): Promise<Resolved> {
    if ("entryId" in target) {
      const entry = options.entries.find((row) => row.id === target.entryId)
      if (entry === undefined) throw new Error(`the catalog lists no ${target.entryId}`)
      const tree = await fetchTree(entry.source, options.marketDir)
      const dir = insideTree(tree.root, entry.source.path)
      if (!existsSync(dir)) {
        throw new Error(`${entry.source.git} at ${tree.commit} has no ${entry.source.path ?? "."}`)
      }
      return { entry, dir, commit: tree.commit }
    }

    const link = parseLink(target.source)
    const fetched = await fetchSource(link, options.marketDir, { refresh: true })
    const kind = pickKind(fetched.dir)
    return {
      entry: entryFor(kind, fetched.dir, link),
      dir: fetched.dir,
      commit: fetched.commit,
      link: target.source,
    }
  }

  return {
    id: "bundled",
    async list(query?: MarketQuery) {
      const rows = filterCatalog(options.entries, query)
      for (const row of rows) {
        if (row.featured === undefined || framed.has(row.id)) continue
        await publishPreview(row, options.marketDir, options.host.pages)
        framed.add(row.id)
      }
      return rows
    },

    async inspect(target) {
      const { entry, dir, commit } = await resolve(target)
      const entryId = "entryId" in target ? target.entryId : undefined
      return inspectEntry(entry, dir, commit, {}, entryId).inspection
    },

    async install(target): Promise<InstallReport> {
      const { entry, dir, commit, link } = await resolve(target)
      return (await installEntry(entry, dir, commit, options.host, link, target.expectedVersion)).report
    },

    async uninstall(entryId) {
      await uninstallEntry(entryId, options.host)
    },

    async update(entryId, expectedVersion): Promise<InstallReport> {
      const record = await createRecords(options.host.state).get(entryId)
      if (record === undefined) throw new Error(`nothing is installed as ${entryId}`)

      const tree = await fetchTree(record.source, options.marketDir, { refresh: true })
      const dir = insideTree(tree.root, record.source.path)
      if (!existsSync(dir)) {
        throw new Error(`${record.source.git} at ${tree.commit} has no ${record.source.path ?? "."}`)
      }
      const entry =
        record.link === undefined
          ? (options.entries.find((row) => row.id === entryId) ??
            entryFor(record.kind, dir, record.source))
          : entryFor(record.kind, dir, record.source)

      return (await installUpdate(entryId, entry, dir, tree.commit, options.host, record.link, expectedVersion)).report
    },
  }
}

/**
 * The row a pasted address makes (§9): what the fetched tree says it is, with
 * the identity the installed folder takes. A link names no catalog row, so its
 * author, license and tags are empty rather than invented.
 */
function entryFor(kind: MarketEntryKind, dir: string, source: MarketEntrySource): MarketEntry {
  const identity = linkIdentity(dir, kind)
  const described = describe(kind, dir)
  return {
    id: identity.id,
    kind,
    name: identity.name,
    tagline: described,
    description: described,
    author: "",
    license: "",
    tags: [],
    source,
    tier: "community",
  }
}

/** The one line a linked entry can honestly say about itself, read from its own tree (§9). */
function describe(kind: MarketEntryKind, dir: string): string {
  switch (kind) {
    case "skill":
      return readSkill(dir).description
    case "duck":
      return readSpec(specOf(dir)).description
    case "plugin":
      return `runs code inside the core process`
  }
}

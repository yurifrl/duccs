import { existsSync } from "node:fs"

import type { InstallReport, MarketInspection, MarketSource, MarketTarget } from "@duck/contracts"

import { filterCatalog } from "../catalog"
import { duckNeeds } from "../inspect"
import type { InstallHost } from "../install"
import { checkCommit, reviewedEntry, uninstallEntry } from "../install"
import { createRecords } from "../records"
import { definitionFiles, type Definition, readDefinition } from "./reader"

/**
 * A marketplace that is a set of folders (§9): every definition file in them is a row. Adding
 * to the marketplace is putting a file in a folder, and adding a marketplace is naming a folder,
 * so this source reads no index and fetches nothing.
 *
 * The folders are asked for on every call, which is how one named in the settings page a moment
 * ago is already listed.
 */
export interface FolderSourceOptions {
  /** The id the host registers the source under. */
  id: string
  /** The folders to read, in order; a row two folders define belongs to the first. */
  folders: () => string[]
  host: InstallHost
  /** Told about a file that could not be read, so a typo is said rather than swallowed. */
  report?: (message: string) => void
}

/** A folder marketplace, and the rows whose files ask to be added without being asked for. */
export interface FolderSource extends MarketSource {
  /** The ids of the rows whose definition says `addOnFirstStart` (§9). */
  addedOnFirstStart(): string[]
}

export function createFolderSource(options: FolderSourceOptions): FolderSource {
  const report = options.report ?? ((message) => process.stderr.write(`market: ${message}\n`))

  /** Every definition the folders hold now, each id once. */
  function definitions(): Definition[] {
    const found = new Map<string, Definition>()
    for (const folder of options.folders()) {
      if (!existsSync(folder)) continue
      for (const file of definitionFiles(folder)) {
        try {
          const definition = readDefinition(file)
          if (!found.has(definition.entry.id)) found.set(definition.entry.id, definition)
        } catch (error) {
          report(error instanceof Error ? error.message : String(error))
        }
      }
    }
    return [...found.values()]
  }

  /** The definition a target names; a pasted address is not something a folder resolves. */
  function named(target: MarketTarget): Definition {
    if (!("entryId" in target)) throw new Error(`${options.id} lists files, not addresses`)
    const definition = definitions().find((candidate) => candidate.entry.id === target.entryId)
    if (definition === undefined) throw new Error(`${options.id} has no ${target.entryId}`)
    return definition
  }

  function inspection(definition: Definition): MarketInspection {
    return {
      kind: definition.entry.kind,
      name: definition.entry.name,
      entryId: definition.entry.id,
      commit: definition.entry.source.ref,
      needs: definition.spec ? duckNeeds(definition.entry, definition.spec, {}) : [],
      ...(definition.spec === undefined ? {} : { spec: definition.spec }),
    }
  }

  async function install(definition: Definition, expectedVersion?: number, expectedCommit?: string): Promise<InstallReport> {
    checkCommit(expectedCommit, definition.entry.source.ref)
    const records = createRecords(options.host.state)
    const previous = await records.get(definition.entry.id)
    await definition.install(options.host, expectedVersion)
    await records.save({
      entryId: definition.entry.id,
      kind: definition.entry.kind,
      name: definition.installs,
      source: definition.entry.source,
      commit: definition.entry.source.ref,
      installedAt: Date.now(),
      [definition.entry.kind]: definition.installs,
    })
    return {
      ...inspection(definition),
      ok: true,
      ...(previous === undefined ? {} : { previousCommit: previous.commit }),
    }
  }

  return {
    id: options.id,
    addedOnFirstStart: () =>
      definitions()
        .filter((definition) => definition.addOnFirstStart)
        .map((definition) => definition.entry.id),
    list: async (query) => filterCatalog(definitions().map((definition) => definition.entry), query),
    async inspect(target) {
      const definition = named(target)
      const record = await createRecords(options.host.state).get(definition.entry.id)
      return reviewedEntry(definition.entry, inspection(definition), record)
    },
    install: async (target) => install(named(target), target.expectedVersion, "entryId" in target ? target.expectedCommit : undefined),
    uninstall: (entryId, expectedCommit) => uninstallEntry(entryId, options.host, expectedCommit),
    // A file has no upstream to fetch: updating is installing what the file says now.
    update: async (entryId, expectedVersion, expectedCommit) => install(named({ entryId }), expectedVersion, expectedCommit),
  }
}

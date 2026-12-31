import type {
  FoundProvider,
  Provider,
  ProviderCatalog,
  ProviderRegistry,
  ProviderRows,
  ProviderSource,
  ProviderVerb,
  ProviderVersion,
  RegistryEntry,
  SecretStore,
  SettingsKeyWrite,
} from "@duck/contracts"

import { CommandRefusedError } from "../client/commands"
import { writeKey as intoStore } from "./keys"

/**
 * The providers as the interface sees it (§3): every provider the registered sources offer now, each
 * with its status, its models and the driver a turn on it runs — and the verbs a source may carry, sent
 * to the source that owns the provider, as `market.*` is sent to the source that lists the row.
 */

/** A source's verbs, in one fixed order, so every page draws the same controls in the same places (§3). */
function verbsOf(source: ProviderSource): ProviderVerb[] {
  const verbs: ProviderVerb[] = []
  if (source.scan !== undefined) verbs.push("scan")
  if (source.registry !== undefined) verbs.push("registry")
  if (source.restart !== undefined) verbs.push("restart")
  if (source.checkUpdate !== undefined) verbs.push("checkUpdate")
  return verbs
}

/**
 * The whole answer to `providers.list` (§3): every provider the sources offer now, and each source
 * with the ids it lists and the verbs it carries. A control is drawn from a verb, so the page cannot
 * learn which ones exist from the rows alone.
 *
 * A row two sources list belongs to the first, as a row two sources list answers once, so its verbs
 * are that source's. A source that cannot list contributes none: one broken source must not empty
 * the page, or stop a duck from resolving its provider.
 */
export async function catalogOf(
  sources: readonly ProviderSource[],
  report: (sourceId: string, error: unknown) => void,
): Promise<ProviderRows> {
  const catalog: ProviderRows = { providers: [], sources: [] }
  const seen = new Set<string>()
  for (const source of sources) {
    let listed: readonly Provider[]
    try {
      listed = await source.list()
    } catch (error) {
      report(source.id, error)
      continue
    }
    const owned: string[] = []
    for (const row of listed) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      catalog.providers.push(row)
      owned.push(row.id)
    }
    catalog.sources.push({ id: source.id, providers: owned, verbs: verbsOf(source) })
  }
  return catalog
}

/**
 * Every provider the sources offer, in load order, one row per id so a provider two sources list
 * answers once. A source that cannot list contributes none: one broken source must not empty the
 * page, or stop a duck from resolving its provider.
 */
export async function listProviders(
  sources: readonly ProviderSource[],
  report: (sourceId: string, error: unknown) => void = () => {},
): Promise<Provider[]> {
  return (await catalogOf(sources, report)).providers
}

/**
 * Asks every source one verb, in load order, and drops a row whose key an earlier source already
 * answered. A source without the verb is skipped; a source that throws is reported and skipped, so
 * one broken source never empties the answer.
 */
async function fromSources<T>(
  sources: readonly ProviderSource[],
  report: (sourceId: string, error: unknown) => void,
  ask: (source: ProviderSource) => Promise<readonly T[]> | undefined,
  key: (row: T) => string,
): Promise<T[]> {
  const rows: T[] = []
  const seen = new Set<string>()
  for (const source of sources) {
    const asking = ask(source)
    if (asking === undefined) continue
    let listed: readonly T[]
    try {
      listed = await asking
    } catch (error) {
      report(source.id, error)
      continue
    }
    for (const row of listed) {
      const at = key(row)
      if (seen.has(at)) continue
      seen.add(at)
      rows.push(row)
    }
  }
  return rows
}

export interface ProviderOptions {
  /** The registered sources, in the order the host loaded them; read on every call. */
  sources: () => ProviderSource[]
  /** A source that could not answer, so one broken source is reported and not thrown. */
  report: (sourceId: string, error: unknown) => void
  /** Where a provider's key is kept, asked whether this computer has one at all (§11). */
  secrets: SecretStore
}

export interface Providers {
  /**
   * "Connected", "Other providers" and the verbs behind them: every provider with the models and
   * status it reports now, and each source with what it lists and can do.
   */
  catalog(): Promise<ProviderCatalog>
  /** "Found on this computer": what the sources that can look around found, from all of them. */
  scan(): Promise<FoundProvider[]>
  registrySearch(query: string): Promise<RegistryEntry[]>
  registryInstall(source: string, entryId: string): Promise<void>
  /** Takes back out what an install put in; the source that listed the row does the removing. */
  registryRemove(source: string, entryId: string): Promise<void>
  /**
   * Puts a key the person typed in the store, or takes the saved one out, for a provider whose row
   * reports where its key is (§11). A provider whose source reports no key takes none: the store is
   * left alone and the command is refused, so no page can save a key nothing would ever read.
   */
  writeKey(write: SettingsKeyWrite): Promise<void>
  /** Restarts every runtime that can be restarted, or the one behind a provider. */
  restart(providerId?: string): Promise<void>
  checkUpdate(providerId: string): Promise<ProviderVersion>
}

export function openProviders(options: ProviderOptions): Providers {
  function loaded(): ProviderSource[] {
    const sources = options.sources()
    if (sources.length === 0) throw new CommandRefusedError("no provider source is loaded")
    return sources
  }

  /**
   * The source that lists a provider and the row it lists it as; the first source wins, as a row
   * two sources list does. A provider no source offers is refused, as is a row with no key to write.
   */
  async function offeringOf(
    providerId: string,
  ): Promise<{ source: ProviderSource; row: Provider }> {
    for (const source of loaded()) {
      const rows = await source.list().catch(() => [])
      const row = rows.find((entry) => entry.id === providerId)
      if (row !== undefined) return { source, row }
    }
    throw new CommandRefusedError(`no provider source offers "${providerId}"`)
  }

  /** The source a registry row came from, by the id it put on the row. */
  function registryOf(sourceId: string): ProviderRegistry {
    const source = loaded().find((entry) => entry.id === sourceId)
    if (source === undefined)
      throw new CommandRefusedError(`no provider source "${sourceId}" is loaded`)
    if (source.registry === undefined) {
      throw new CommandRefusedError(`provider source "${sourceId}" has no registry`)
    }
    return source.registry
  }

  return {
    async catalog() {
      return {
        ...(await catalogOf(options.sources(), options.report)),
        keyStoreAvailable: await options.secrets.available(),
      }
    },
    async scan() {
      return fromSources(
        options.sources(),
        options.report,
        (source) => source.scan?.(),
        (row) => row.id,
      )
    },
    async registrySearch(query) {
      return fromSources(
        options.sources(),
        options.report,
        (source) => source.registry?.search(query),
        (row) => `${row.source}/${row.id}`,
      )
    },
    async registryInstall(source, entryId) {
      await registryOf(source).install(entryId)
    },
    async registryRemove(source, entryId) {
      await registryOf(source).remove(entryId)
    },
    async writeKey(write) {
      const { row } = await offeringOf(write.provider)
      if (row.key === undefined) {
        throw new CommandRefusedError(
          `"${write.provider}" takes no key: its source reports no key for it`,
        )
      }
      await intoStore(options.secrets, write)
    },
    async restart(providerId) {
      if (providerId !== undefined) {
        const { source } = await offeringOf(providerId)
        if (source.restart === undefined) {
          throw new CommandRefusedError(
            `provider source "${source.id}" cannot restart "${providerId}"`,
          )
        }
        await source.restart(providerId)
        return
      }
      for (const source of options.sources()) await source.restart?.()
    },
    async checkUpdate(providerId) {
      const { source } = await offeringOf(providerId)
      if (source.checkUpdate === undefined) {
        throw new CommandRefusedError(`provider source "${source.id}" cannot check for updates`)
      }
      return source.checkUpdate(providerId)
    },
  }
}

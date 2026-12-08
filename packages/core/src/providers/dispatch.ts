import type {
  FoundProvider,
  Provider,
  ProviderRegistry,
  ProviderSource,
  ProviderVersion,
  RegistryEntry,
} from "@duck/contracts"

import { CommandRefusedError } from "../client/commands"

/**
 * The providers as the interface sees it (§3): every provider the registered sources offer now, each
 * with its status, its models and the driver a turn on it runs — and the verbs a source may carry, sent
 * to the source that owns the provider, as `market.*` is sent to the source that lists the row.
 */

/**
 * Every provider the sources offer, in load order, one row per id so a provider two sources list
 * answers once. A source that cannot list contributes none: one broken source must not empty the
 * page, or stop a duck from resolving its provider.
 */
export function listProviders(
  sources: readonly ProviderSource[],
  report?: (sourceId: string, error: unknown) => void,
): Promise<Provider[]> {
  return fromSources(
    sources,
    report ?? (() => {}),
    (source) => source.list(),
    (row) => row.id,
  )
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
}

export interface Providers {
  /** "Connected" and "Other providers": every provider, with the models and status it reports now. */
  list(): Promise<Provider[]>
  /** "Found on this computer": what the sources that can look around found, from all of them. */
  scan(): Promise<FoundProvider[]>
  registrySearch(query: string): Promise<RegistryEntry[]>
  registryInstall(source: string, entryId: string): Promise<void>
  /** Takes back out what an install put in; the source that listed the row does the removing. */
  registryRemove(source: string, entryId: string): Promise<void>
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

  /** The source that lists a provider; the first one wins, as a row two sources list does. */
  async function ownerOf(providerId: string): Promise<ProviderSource> {
    for (const source of loaded()) {
      const rows = await source.list().catch(() => [])
      if (rows.some((row) => row.id === providerId)) return source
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
    list: () => listProviders(options.sources(), options.report),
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
    async restart(providerId) {
      if (providerId !== undefined) {
        const source = await ownerOf(providerId)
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
      const source = await ownerOf(providerId)
      if (source.checkUpdate === undefined) {
        throw new CommandRefusedError(`provider source "${source.id}" cannot check for updates`)
      }
      return source.checkUpdate(providerId)
    },
  }
}

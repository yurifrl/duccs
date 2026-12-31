import type {
  InstallReport,
  MarketEntry,
  MarketInspection,
  MarketQuery,
  MarketSource,
  MarketTarget,
} from "@duck/contracts"

import { CommandRefusedError, CommandUnavailableError } from "../client/commands"

/**
 * The marketplace as the interface sees it (§9): one list and one install, over however many
 * sources the plugins registered. A source is the extension point — a plugin that registers one
 * is in the marketplace, and nothing here knows what any of them reads from.
 *
 * A row belongs to the source that lists it, so a command that names a row goes to that source.
 * A pasted address names no row; the sources are asked in order and the first that resolves it
 * answers.
 */
export interface Market {
  list(query?: MarketQuery): Promise<MarketEntry[]>
  inspect(target: MarketTarget): Promise<MarketInspection>
  install(target: MarketTarget): Promise<InstallReport>
  uninstall(entryId: string, expectedCommit?: string): Promise<void>
  update(entryId: string, expectedVersion?: number, expectedCommit?: string): Promise<InstallReport>
}

export interface MarketOptions {
  /** The registered sources, in the order the host loaded them; read on every call. */
  sources: () => MarketSource[]
  /** A source that could not list, so one broken source does not empty the marketplace. */
  report: (sourceId: string, error: unknown) => void
}

export function openMarket(options: MarketOptions): Market {
  function loaded(): MarketSource[] {
    const sources = options.sources()
    if (sources.length === 0) throw new CommandUnavailableError("no marketplace source is loaded")
    return sources
  }

  /** The source that lists one row; a row two sources list belongs to the first. */
  async function owner(entryId: string): Promise<MarketSource> {
    for (const source of loaded()) {
      const rows = await source.list().catch(() => [])
      if (rows.some((row) => row.id === entryId)) return source
    }
    throw new CommandRefusedError(`no marketplace lists "${entryId}"`)
  }

  /** Runs one command against a target: the row's own source, or the first that takes the address. */
  async function onTarget<T>(
    target: MarketTarget,
    run: (source: MarketSource) => Promise<T>,
  ): Promise<T> {
    if ("entryId" in target) return run(await owner(target.entryId))
    let refusal: unknown
    for (const source of loaded()) {
      try {
        return await run(source)
      } catch (error) {
        refusal ??= error
      }
    }
    throw refusal
  }

  /** A reviewed mutation must use the same catalog owner and an opted-in revision.
   * The source checks the bytes again when it applies the change. */
  async function checkReview(
    source: MarketSource, entryId: string, action: "install" | "update" | "uninstall",
    expectedCommit?: string, expectedVersion?: number,
  ) {
    if (expectedCommit === undefined) return
    const item = await source.inspect({ entryId })
    const removing = action === "uninstall"
    const commit = removing ? item.installedCommit : item.commit
    if (!item.reviewable || item.entryId !== entryId || commit !== expectedCommit
      || (action === "install") !== (item.installedCommit === undefined)
      || (removing && item.kind === "duck")
      || (!removing && (item.kind === "duck" || item.duckId) && expectedVersion === undefined)) {
      throw new CommandRefusedError("Marketplace entry changed or unavailable. Inspect it again.")
    }
  }

  return {
    async list(query) {
      const rows: MarketEntry[] = []
      const seen = new Set<string>()
      for (const source of loaded()) {
        let listed: MarketEntry[]
        try {
          listed = await source.list(query)
        } catch (error) {
          options.report(source.id, error)
          continue
        }
        for (const row of listed) {
          if (seen.has(row.id)) continue
          seen.add(row.id)
          rows.push(row)
        }
      }
      return rows
    },
    inspect: (target) => onTarget(target, (source) => source.inspect(target)),
    install: (target) => onTarget(target, async source => {
      if ("entryId" in target) await checkReview(source, target.entryId, "install", target.expectedCommit, target.expectedVersion)
      return source.install(target)
    }),
    async uninstall(entryId, expectedCommit) {
      const source = await owner(entryId)
      await checkReview(source, entryId, "uninstall", expectedCommit)
      return source.uninstall(entryId, expectedCommit)
    },
    async update(entryId, expectedVersion, expectedCommit) {
      const source = await owner(entryId)
      await checkReview(source, entryId, "update", expectedCommit, expectedVersion)
      return source.update(entryId, expectedVersion, expectedCommit)
    },
  }
}

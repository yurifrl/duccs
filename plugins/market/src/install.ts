import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"

import {
  type DuckPort,
  type InstallReport,
  type MarketEntry,
  type PageServer,
  type PluginPort,
  type ProjectPaths,
  type SkillPort,
  type StatePort,
} from "@duck/contracts"

import { inspectEntry } from "./inspect"
import { createRecords } from "./records"

/**
 * What installing reaches on the host (§2, §9). Every one of these is a port the
 * core hands a plugin, so the market owns no table of its own: a skill install
 * is a folder plus the host's mark, a plugin install is the host's load, and a
 * duck install is a spec the host commits.
 */
export interface InstallHost {
  paths: ProjectPaths
  state: StatePort
  ducks: DuckPort
  skills: SkillPort
  plugins: PluginPort
  pages: PageServer
}

/** What an install left: its report, and the id of the duck it created when it made one (§9). */
export interface Installed {
  report: InstallReport
  duckId?: string
}


/**
 * Installs one entry from the tree it was fetched into (§9), then records which
 * catalog row or link put it there. The record is the only thing this plugin
 * keeps, because the documents naming an install belong to the host.
 */
export async function installEntry(
  entry: MarketEntry,
  dir: string,
  commit: string,
  host: InstallHost,
  link?: string,
  expectedVersion?: number,
): Promise<Installed> {
  const records = createRecords(host.state)
  const { id, inspection } = inspectEntry(entry, dir, commit, {}, link === undefined ? entry.id : undefined)
  const key = link === undefined ? entry.id : id
  const previous = await records.get(key)
  let duckId: string | undefined

  switch (inspection.kind) {
    case "skill": {
      const starter = entry.starterDuck
      if (starter !== undefined) await host.ducks.save(starter, expectedVersion)
      replaceFolder(dir, join(host.paths.skills, inspection.name))
      host.skills.changed(inspection.name)
      await records.save({
        entryId: key,
        name: inspection.name,
        kind: "skill",
        source: entry.source,
        commit,
        installedAt: Date.now(),
        ...(link === undefined ? {} : { link }),
        skill: inspection.name,
        ...(starter === undefined ? {} : { duck: starter.id }),
      })
      break
    }
    case "plugin": {
      const target = join(host.paths.plugins, id)
      replaceFolder(dir, target)
      const report = await host.plugins.load(target)
      if (!report.ok) {
        rmSync(target, { recursive: true, force: true })
        throw new Error(`${entry.id} did not load: ${report.failure.reason}`)
      }
      await records.save({
        entryId: key,
        name: inspection.name,
        kind: "plugin",
        source: entry.source,
        commit,
        installedAt: Date.now(),
        ...(link === undefined ? {} : { link }),
        plugin: id,
      })
      break
    }
    case "duck": {
      // The inspection read the tree's spec; installing writes that same document, so a duck
      // entry is never parsed twice.
      const spec = inspection.spec
      if (spec === undefined) throw new Error(`${entry.id} has no spec to install`)
      await host.ducks.save(spec, expectedVersion)
      duckId = spec.id
      await records.save({
        entryId: key,
        name: inspection.name,
        kind: "duck",
        source: entry.source,
        commit,
        installedAt: Date.now(),
        ...(link === undefined ? {} : { link }),
        duck: spec.id,
      })
      break
    }
  }

  return {
    report: {
      ...inspection,
      ok: true,
      ...(previous === undefined ? {} : { previousCommit: previous.commit }),
    },
    ...(duckId === undefined ? {} : { duckId }),
  }
}

/**
 * Removes what one install put in place (§9). A duck's spec is a document the
 * host owns and exposes no removal for, so an installed duck is refused by name
 * rather than left behind by a removal that silently did nothing.
 */
export async function uninstallEntry(entryId: string, host: InstallHost): Promise<void> {
  const records = createRecords(host.state)
  const record = await records.get(entryId)
  if (record === undefined) throw new Error(`nothing is installed as ${entryId}`)

  switch (record.kind) {
    case "skill": {
      const folder = join(host.paths.skills, record.skill!)
      rmSync(folder, { recursive: true, force: true })
      host.skills.changed(record.skill!)
      break
    }
    case "plugin": {
      await host.plugins.unload(record.plugin!)
      rmSync(join(host.paths.plugins, record.plugin!), { recursive: true, force: true })
      break
    }
    case "duck": {
      throw new Error(
        `${record.duck} is a duck the core holds; this build hands plugins no way to remove a duck's spec`,
      )
    }
  }

  await records.remove(entryId)
}

/** Re-installs what a record pinned, so an update reports the commit it replaced (§9). */
export async function installUpdate(
  entryId: string,
  entry: MarketEntry,
  dir: string,
  commit: string,
  host: InstallHost,
  link?: string,
  expectedVersion?: number,
): Promise<Installed> {
  const records = createRecords(host.state)
  const previous = await records.get(entryId)
  const installed = await installEntry(entry, dir, commit, host, link, expectedVersion)
  if (previous !== undefined && installed.report.commit === previous.commit) {
    const { previousCommit: _replaced, ...rest } = installed.report
    return { ...installed, report: rest }
  }
  return installed
}

/** Writes one fetched folder over the installed one, so nothing from an older commit survives (§9). */
export function replaceFolder(from: string, to: string): void {
  if (!existsSync(from)) throw new Error(`${from} is not there to install`)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(join(to, ".."), { recursive: true })
  cpSync(from, to, { recursive: true })
  rmSync(join(to, ".git"), { recursive: true, force: true })
}

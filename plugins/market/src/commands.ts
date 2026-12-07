import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import {
  type Commands,
  type DuckExport,
  type InstalledSkill,
  type MarketSource,
  type ProjectPaths,
  type SkillPort,
} from "@duck/contracts"

import type { InstallHost } from "./install"

/** The name a skill folder takes: the same rule `SKILL.md` states it under (§7). */
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * The commands the market plugin answers itself (§9, §11): the five `market.*`
 * ones a source carries, plus the four that act on a duck or a skill rather
 * than a catalog. Every one of them goes through the source or the host port,
 * so the plugin keeps no state a restart would lose.
 */
export function registerMarketCommands(
  commands: Commands,
  source: MarketSource,
  host: InstallHost,
): void {
  commands.register("market.list", async (query) => ({ entries: await source.list(query) }))
  commands.register("market.inspect", async (payload) =>
    source.inspect({ source: payload.source }),
  )
  commands.register("market.install", async (target) => source.install(target))
  commands.register("market.uninstall", async (payload) => {
    await source.uninstall(payload.entryId)
    return null
  })
  commands.register("market.update", async (payload) => source.update(payload.entryId))

  commands.register("duck.export", async (payload) => exportDuck(host, payload.duckId))
  commands.register("duck.import", async (target) => {
    const report = await source.install(target)
    const spec = await host.ducks.get(report.entryId ?? report.name)
    if (spec === undefined) throw new Error(`installing ${report.name} left no duck to name`)
    return { duckId: spec.id }
  })

  commands.register("skill.create", async (payload) => createSkill(host.paths, host.skills, payload))
  commands.register("skill.list", async () => ({ skills: await host.skills.installed() }))
}

/** A duck as an entry a catalog could carry: the spec, and the row fields around it (§9). */
async function exportDuck(host: InstallHost, duckId: string): Promise<DuckExport> {
  const spec = await host.ducks.get(duckId)
  if (spec === undefined) throw new Error(`no duck is called ${duckId}`)
  return {
    spec,
    entry: {
      name: spec.name,
      tagline: spec.title,
      description: spec.description,
      author: "",
      license: "",
      tags: [],
      tier: "community",
    },
  }
}

/**
 * A skill written in the app (§7, §9): one folder whose only file is `SKILL.md`,
 * which is the same shape an installed skill has, so nothing downstream can
 * tell them apart.
 */
async function createSkill(
  paths: ProjectPaths,
  skills: SkillPort,
  payload: { name: string; description: string },
): Promise<InstalledSkill> {
  const name = payload.name.trim()
  if (!SKILL_NAME.test(name)) {
    throw new Error(`a skill's name is letters, digits, dots, dashes and underscores: ${name}`)
  }
  const folder = join(paths.skills, name)
  if (existsSync(folder)) throw new Error(`a skill named ${name} is already installed`)

  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, "SKILL.md"), header(name, payload.description.trim()))
  skills.changed(name)
  return { name, description: payload.description.trim(), path: folder, installedAt: Date.now() }
}

/** The `SKILL.md` a skill made in the app starts as (§7). */
function header(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${description}\n`
}

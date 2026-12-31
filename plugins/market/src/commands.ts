import { mkdirSync, writeFileSync } from "node:fs"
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
import { folderName } from "./inspect"

/**
 * Duck and skill commands owned by the marketplace plugin.
 */
export function registerMarketCommands(
  commands: Commands,
  source: MarketSource,
  host: InstallHost,
): void {
  commands.register("duck.export", async (payload) => exportDuck(host, payload.duckId))
  commands.register("duck.import", async (target) => {
    const inspected = await source.inspect(target)
    if (inspected.kind !== "duck") throw new Error("Expected a duck definition")
    const report = await source.install(target)
    if (!report.ok || !report.spec) throw new Error("No duck was installed")
    return { duckId: report.spec.id }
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
export async function createSkill(
  paths: ProjectPaths,
  skills: SkillPort,
  payload: { name: string; description: string },
): Promise<InstalledSkill> {
  const name = payload.name.trim()
  if (!folderName.test(name)) {
    throw new Error(`a skill's name is letters, digits, dots, dashes and underscores: ${name}`)
  }
  const folder = join(paths.skills, name)
  mkdirSync(paths.skills, { recursive: true })
  // Reserve a new folder. A second request cannot overwrite a skill or follow an existing symlink.
  mkdirSync(folder)
  writeFileSync(join(folder, "SKILL.md"), header(name, payload.description.trim()), { flag: "wx" })
  skills.changed(name)
  return { name, description: payload.description.trim(), path: folder, installedAt: Date.now() }
}

/** The `SKILL.md` a skill made in the app starts as (§7). */
function header(name: string, description: string): string {
  const line = description.replace(/[\r\n]+/g, " ")
  return `---\nname: ${name}\ndescription: ${line}\n---\n\n# ${name}\n\n${description}\n`
}

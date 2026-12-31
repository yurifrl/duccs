import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, join } from "node:path"

import {
  type DuckSpec,
  DuckSpecSchema,
  type MarketEntry,
  type MarketInspection,
  type PluginManifest,
  PluginManifestSchema,
} from "@duck/contracts"

import { walk } from "./cache"

/**
 * What the install dialog shows before anything is written (§9). The catalog
 * cannot know what code needs, so every line here is read from the fetched
 * tree, and nothing the catalog says about an entry's needs exists.
 */
export interface InspectContext {
  /**
   * The capability ids this build registers, when the host can name them; a duck
   * needing another cannot run (§3). A source that cannot see the build's
   * registrations reports the grants as line items instead of guessing.
   */
  capabilities?: readonly string[]
  /** The driver ids this build registers (§2, §3), on the same terms. */
  drivers?: readonly string[]
}

export const folderName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * What inspecting one entry found (§9): the row it would install, and the
 * inspection the core answers `market.inspect` with.
 */
export interface Inspected {
  id: string
  entry: MarketEntry
  inspection: MarketInspection
}

/** A skill's header: the name it installs under and the line a duck is told (§7). */
export interface SkillHeader {
  name: string
  description: string
}

/**
 * Reads one entry from the fetched tree (§9): its kind, its name, the commit it
 * resolved to, and what installing it needs. The row's kind picks the scan,
 * because only the tree can say what a skill's header, a plugin's manifest or a
 * duck's spec requires. `entryId` is the catalog row the target named, and is
 * left out when the target was a pasted link, which no catalog lists.
 */
export function inspectEntry(
  entry: MarketEntry,
  dir: string,
  commit: string,
  context: InspectContext,
  entryId?: string,
): Inspected {
  const row = entryId === undefined ? {} : { entryId }
  switch (entry.kind) {
    case "skill": {
      const header = readSkill(dir)
      return {
        entry,
        id: header.name,
        inspection: { kind: "skill", name: header.name, ...row, commit, needs: skillNeeds(dir) },
      }
    }
    case "plugin": {
      const manifest = readManifest(dir)
      if (!folderName.test(manifest.id)) throw new Error("Invalid plugin folder name")
      return {
        entry,
        id: manifest.id,
        inspection: {
          kind: "plugin",
          name: manifest.name,
          ...row,
          commit,
          needs: pluginNeeds(dir, manifest),
        },
      }
    }
    case "duck": {
      const spec = readSpec(specOf(dir))
      return {
        entry,
        id: spec.id,
        inspection: {
          kind: "duck",
          name: spec.name,
          ...row,
          commit,
          needs: duckNeeds(entry, spec, context),
          spec,
        },
      }
    }
  }
}

/** A skill's folder as it stands: `SKILL.md`'s header, or the refusal naming the file (§7). */
export function readSkill(folder: string): SkillHeader {
  const file = join(folder, "SKILL.md")
  if (!existsSync(file)) throw new Error(`a skill is a folder with SKILL.md; ${folder} has none`)
  const text = readFileSync(file, "utf8")
  const header = frontMatter(text)
  const name = header.name ?? basename(folder)
  const description = header.description
  if (description === undefined) throw new Error(`${file} states no description in its header`)
  if (!folderName.test(name)) {
    throw new Error(`${file} names a skill that is not a folder name: ${name}`)
  }
  return { name, description }
}

/**
 * An exported duck spec, read from the file the entry names. A duck entry is
 * the spec document itself, which is why exporting one is all publishing needs (§9).
 */
export function readSpec(file: string): DuckSpec {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    throw new Error(`${file} is not a duck spec: it is not JSON`)
  }
  return DuckSpecSchema.parse(parsed)
}

/** True when a path is a folder on this machine, as opposed to a URL or a file (§9). */
export function isFolder(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() === true && !path.includes("://")
}

/** The single `.json` at a folder's root that parses as a duck spec, if it has one (§9). */
export function specFile(folder: string): string | undefined {
  if (!isFolder(folder)) return undefined
  const files = readdirSync(folder)
    .filter((name) => name.endsWith(".json") && name !== "plugin.json")
    .map((name) => join(folder, name))
  return files.find((file) => {
    try {
      readSpec(file)
      return true
    } catch {
      return false
    }
  })
}

/**
 * The spec file a duck entry names (§9): the file itself, or the one spec a
 * folder holds, refused when the folder holds none.
 */
export function specOf(entry: string): string {
  if (!isFolder(entry)) return entry
  const file = specFile(entry)
  if (file === undefined) throw new Error(`${entry} holds no duck spec`)
  return file
}

function skillNeeds(dir: string): string[] {
  const header = readSkill(dir)
  const files = walk(dir)
  const needs = [`adds the skill \`${header.name}\`: read by the duck at \`/skills/${header.name}\``]
  const scripts = files.filter((path) => path.startsWith("scripts/") || path.startsWith("bin/"))
  if (scripts.length > 0) {
    needs.push(
      `carries ${scripts.length} script(s) the duck may run in its workspace shell, such as ${scripts[0]}`,
    )
  }
  needs.push(`writes ${files.length} file(s) as one read-only folder`)
  return needs
}

/** A plugin's manifest, read from its folder: the id it installs under (§2, §9). */
export function readManifest(dir: string): PluginManifest {
  const file = join(dir, "plugin.json")
  if (!existsSync(file)) throw new Error(`a plugin is a folder with plugin.json; ${dir} has none`)
  return PluginManifestSchema.parse(JSON.parse(readFileSync(file, "utf8")))
}

function pluginNeeds(dir: string, manifest: PluginManifest): string[] {
  const needs = [
    `runs code inside the core process as \`${manifest.id}\``,
    `requires app version ${manifest.appVersion}`,
  ]
  if (manifest.view !== undefined) needs.push(`adds a view bundle: ${manifest.view}`)
  const deps = dependencies(dir)
  if (deps.length > 0) needs.push(`imports ${deps.length} package(s): ${deps.join(", ")}`)
  return needs
}

export function duckNeeds(entry: MarketEntry, spec: DuckSpec, context: InspectContext): string[] {
  const needs = [`adds the duck \`${spec.name}\` as \`${spec.id}\``]
  const grants = spec.capabilities.map((grant) => grant.id)
  if (grants.length > 0) needs.push(`uses capabilities: ${grants.join(", ")}`)
  const missing = grants.filter((id) => context.capabilities !== undefined && !context.capabilities.includes(id))
  if (missing.length > 0) {
    needs.push(`needs capabilities this build does not have: ${missing.join(", ")}`)
  }
  if (spec.driver !== undefined && context.drivers !== undefined && !context.drivers.includes(spec.driver)) {
    needs.push(`needs a driver this build does not have: ${spec.driver}`)
  }
  if (spec.model !== undefined) needs.push(`calls ${spec.model.provider}:${spec.model.model}`)
  if (spec.skills.length > 0) {
    needs.push(`reads skills that must be installed first: ${spec.skills.join(", ")}`)
  }
  if (entry.starterDuck !== undefined) needs.push("ships a starter duck, which the entry installs")
  return needs
}

/** The dependencies a plugin's own manifest declares, for the dialog to count (§9). */
function dependencies(dir: string): string[] {
  const file = join(dir, "package.json")
  if (!existsSync(file)) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return []
  }
  if (typeof parsed !== "object" || parsed === null || !("dependencies" in parsed)) return []
  const deps = parsed.dependencies
  if (typeof deps !== "object" || deps === null) return []
  return Object.entries(deps).map(([name, version]) => `${name}@${String(version)}`)
}

/** The `key: value` pairs at the top of a markdown file, between two `---` lines (§7). */
function frontMatter(text: string): Record<string, string> {
  const lines = text.split("\n")
  if (lines[0]?.trim() !== "---") return {}
  const found: Record<string, string> = {}
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") return found
    const at = line.indexOf(":")
    if (at <= 0) continue
    found[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^["']|["']$/g, "")
  }
  return {}
}

import type { InstalledSkill } from "@duck/contracts"
import { readdirSync, statSync, readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * The skills a duck may read (§3, §7): one installed folder per skill under the
 * data folder's `skills/`, each with a `SKILL.md` whose frontmatter says what it
 * is. The index only reads the header — the duck opens the folder itself — so a
 * skill's body never enters a prompt.
 */

/** One skill as the prompt index lists it. */
export interface SkillEntry {
  /** The folder name, which is also the mount's last segment. */
  name: string
  /** The one line its header carries; empty when the header names none. */
  description: string
}

/** The skills a spec names that are installed, in the spec's order (§3). */
export function readSkillIndex(names: readonly string[], dir: string): SkillEntry[] {
  const entries: SkillEntry[] = []
  for (const name of names) {
    const header = readHeader(join(dir, name))
    if (header === undefined) continue
    entries.push({ name, description: header })
  }
  return entries
}

/**
 * The `description` a skill's `SKILL.md` frontmatter carries, or `undefined`
 * when the folder holds no readable skill at all. A skill without one still
 * counts: the folder is what the duck reads.
 */
function readHeader(folder: string): string | undefined {
  let text: string
  try {
    text = readFileSync(join(folder, "SKILL.md"), "utf8")
  } catch {
    return undefined
  }
  const lines = text.split("\n")
  if (lines[0]?.trim() !== "---") return ""
  for (const line of lines.slice(1)) {
    const trimmed = line.trim()
    if (trimmed === "---") break
    const match = /^description:\s*(.*)$/.exec(trimmed)
    if (match !== null) return unquote(match[1] ?? "")
  }
  return ""
}

/** A frontmatter scalar, without the quotes a header may wrap it in. */
function unquote(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2) {
    const first = trimmed.charAt(0)
    const last = trimmed.charAt(trimmed.length - 1)
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1)
    }
  }
  return trimmed
}

/** The same folder index powers prompt assembly and the installed skill list. */
export function installedSkills(dir: string): InstalledSkill[] {
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  return readSkillIndex(names, dir).map((entry) => {
    const path = join(dir, entry.name)
    return { ...entry, path, installedAt: Math.floor(statSync(path).birthtimeMs) }
  })
}

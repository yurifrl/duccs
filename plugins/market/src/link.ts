import { existsSync } from "node:fs"
import { resolve } from "node:path"

import type { MarketEntryKind, MarketEntrySource } from "@duck/contracts"

import { isFolder, readManifest, readSkill, readSpec, specFile } from "./inspect"

/**
 * A pasted address, resolved to where an entry lives (§9): the URL itself, the
 * commit the app pins after it looks, and the folder inside that repository.
 * A folder that is not a repository is its own source, so a local skill
 * installs from a link as well as a remote one.
 */
export type LinkSource = MarketEntrySource

const URL_TREE = /^(?<git>.+?)\/(?:tree|blob)\/(?<ref>[^/]+)(?:\/(?<path>.+))?$/

/**
 * Reads a pasted address as a source. Nothing is fetched here, and nothing is
 * guessed: a shape this does not recognize is refused rather than turned into
 * a clone of something else (§9).
 */
export function parseLink(text: string): LinkSource {
  const trimmed = text.trim()
  if (trimmed === "") throw new Error("an install needs an address")
  if (trimmed.startsWith("-")) throw new Error(`an address never starts with a flag: ${trimmed}`)

  const tree = URL_TREE.exec(trimmed)
  if (tree?.groups !== undefined) {
    const { git, ref, path } = tree.groups
    return { git: withGitSuffix(git), ref, ...(path === undefined ? {} : { path }) }
  }

  if (isFolder(trimmed)) return { git: resolve(trimmed), ref: "HEAD" }
  if (isAddress(trimmed)) return { git: withGitSuffix(trimmed), ref: "HEAD" }

  throw new Error(`an install needs a git address or a folder: ${trimmed}`)
}

/**
 * The kind the fetched tree is, by what it holds at the entry's folder (§9):
 * `SKILL.md` is a skill, `plugin.json` a plugin, and a spec document a duck. A
 * tree that holds none of them, or more than one, is refused with what it has.
 */
export function pickKind(entry: string): MarketEntryKind {
  if (!isFolder(entry)) {
    if (!entry.endsWith(".json")) {
      throw new Error(`${entry} is neither a folder nor a duck spec: an entry ends in SKILL.md, plugin.json or a spec`)
    }
    readSpec(entry)
    return "duck"
  }

  const kinds: MarketEntryKind[] = []
  if (existsSync(`${entry}/SKILL.md`)) kinds.push("skill")
  if (existsSync(`${entry}/plugin.json`)) kinds.push("plugin")
  if (specFile(entry) !== undefined) kinds.push("duck")

  const [only] = kinds
  if (only !== undefined && kinds.length === 1) return only
  if (only === undefined) {
    throw new Error(`${entry} is none of a skill, a plugin or a duck: no SKILL.md, plugin.json or spec`)
  }
  throw new Error(`${entry} is more than one kind at once: ${kinds.join(", ")}`)
}

/**
 * What an entry made from a link is called: the skill's or plugin's own name,
 * and its id, because the installed folder is named after it (§9).
 */
export function linkIdentity(entry: string, kind: MarketEntryKind): { id: string; name: string } {
  switch (kind) {
    case "skill": {
      const header = readSkill(entry)
      return { id: header.name, name: header.name }
    }
    case "plugin": {
      const manifest = readManifest(entry)
      return { id: manifest.id, name: manifest.name }
    }
    case "duck": {
      const file = isFolder(entry) ? specFile(entry) : entry
      if (file === undefined) throw new Error(`${entry} holds no duck spec`)
      const spec = readSpec(file)
      return { id: spec.id, name: spec.name }
    }
  }
}

/** A repository address as `git` wants it: a URL or an ssh path, ending in `.git` when it is a URL. */
function withGitSuffix(git: string): string {
  if (git.endsWith(".git")) return git
  return /^[a-z+]+:\/\//i.test(git) ? `${git}.git` : git
}

function isAddress(text: string): boolean {
  return /^[a-z+]+:\/\//i.test(text) || /^[\w.-]+@[\w.-]+:/.test(text)
}

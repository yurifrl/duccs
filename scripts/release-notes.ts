#!/usr/bin/env bun
import { resolve } from "node:path"
import { parseArgs } from "node:util"

/**
 * What a release says changed: the commits since the release before it, grouped by the type each
 * one's subject declares. This repository commits straight to main, so GitHub's own generated
 * notes, which list merged pull requests, would be empty.
 */
const GROUPS = [
  ["feat", "Features"],
  ["fix", "Fixes"],
  ["perf", "Performance"],
  ["refactor", "Refactoring"],
  ["docs", "Docs"],
  ["build", "Build"],
  ["ci", "CI"],
  ["test", "Tests"],
  ["chore", "Maintenance"],
  ["style", "Maintenance"],
  ["revert", "Reverts"],
] as const
const OTHER = "Other"

export interface Commit {
  sha: string
  subject: string
}

/** `feat(web): add a banner` files under Features as `add a banner`; a subject with no type keeps its words. */
function filed(subject: string): { group: string; text: string } {
  const typed = /^([a-z]+)(\([^)]*\))?!?: (.+)$/.exec(subject)
  if (!typed) return { group: OTHER, text: subject }
  const [, type, scope, text] = typed
  const group = GROUPS.find(([name]) => name === type)?.[1] ?? OTHER
  return { group, text: scope ? `${scope.slice(1, -1)}: ${text}` : text! }
}

export function releaseNotes(commits: readonly Commit[], previous?: string): string {
  if (!commits.length) return previous ? `No changes since \`${previous}\`.\n` : "No changes.\n"
  const groups = new Map<string, string[]>()
  for (const { sha, subject } of commits) {
    const { group, text } = filed(subject)
    groups.set(group, [...(groups.get(group) ?? []), `- ${sha} ${text}`])
  }
  const order = [...new Set(GROUPS.map(([, title]) => title)), OTHER]
  const sections = order.flatMap(title => {
    const lines = groups.get(title)
    return lines ? [`**${title}**\n${lines.join("\n")}`] : []
  })
  return [...(previous ? [`Since \`${previous}\`:`] : []), ...sections].join("\n\n") + "\n"
}

function git(repo: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd: repo, stdout: "pipe", stderr: "pipe" })
  if (result.exitCode) throw new Error(`git ${args[0]} failed: ${result.stderr.toString().trim()}`)
  return result.stdout.toString().trim()
}

/** The newest release that `end` already contains, other than the one being released. */
function previousTag(repo: string, end: string, releasing?: string): string | undefined {
  return git(repo, "tag", "--merged", end, "--sort=-v:refname", "--list", "v*")
    .split("\n")
    .find(tag => tag && tag !== releasing)
}

/** A build of main follows the build before it, when that one is still in `end`'s history. */
function previousBuild(repo: string, end: string, since?: string): string | undefined {
  if (!since) return undefined
  const known = Bun.spawnSync(["git", "merge-base", "--is-ancestor", since, end], { cwd: repo })
  return known.exitCode ? undefined : git(repo, "rev-parse", "--short", since)
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { releasing: { type: "string" }, since: { type: "string" } },
  })
  const repo = resolve(import.meta.dir, "..")
  const end = positionals[0] ?? "HEAD"
  const previous = previousBuild(repo, end, values.since) ?? previousTag(repo, end, values.releasing)
  const log = git(repo, "log", "--no-merges", "--format=%h%x09%s", previous ? `${previous}..${end}` : end)
  const commits = log ? log.split("\n").map(line => {
    const [sha, ...subject] = line.split("\t")
    return { sha: sha!, subject: subject.join("\t") }
  }) : []
  process.stdout.write(releaseNotes(commits, previous))
}

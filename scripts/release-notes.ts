#!/usr/bin/env bun
import { resolve } from "node:path"
import { parseArgs } from "node:util"
import { SOURCES_PATH, sourceCommit } from "./nix-sources"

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

/**
 * What the release machinery commits about a release itself: the version it sets
 * (`chore(release): 1.0.0`) and the Nix sources it records (`chore(nix): package 1.0.0`). They
 * change nothing in the app, so they are not among the changes since a release.
 */
const BOOKKEEPING = /^chore\((release|nix)\): /

/** Where a history starts: the name the notes give it, and the commit the log begins after. */
interface Previous {
  name: string
  commit: string
}

function isAncestor(repo: string, commit: string, end: string): boolean {
  return Bun.spawnSync(["git", "merge-base", "--is-ancestor", commit, end], { cwd: repo }).exitCode === 0
}

/**
 * The commit a release tag was built from. A published release's tag is one commit past it, off the
 * branch, and records it; a tag that is not sealed yet names it.
 */
function builtFrom(repo: string, tag: string): string {
  const file = Bun.spawnSync(["git", "show", `${tag}:${SOURCES_PATH}`], { cwd: repo, stderr: "ignore" })
  const sources: unknown = file.exitCode === 0 ? JSON.parse(file.stdout.toString()) : undefined
  return sourceCommit(sources, tag.slice(1)) ?? git(repo, "rev-parse", `${tag}^{commit}`)
}

/** The newest release built from a commit `end` contains, other than the one being released. */
export function previousRelease(repo: string, end: string, releasing?: string): Previous | undefined {
  for (const tag of git(repo, "tag", "--sort=-v:refname", "--list", "v*").split("\n")) {
    if (!tag || tag === releasing) continue
    const commit = builtFrom(repo, tag)
    if (isAncestor(repo, commit, end)) return { name: tag, commit }
  }
  return undefined
}

/** A build of main follows the build before it, when that one is still in `end`'s history. */
function previousBuild(repo: string, end: string, since?: string): Previous | undefined {
  if (!since || !isAncestor(repo, since, end)) return undefined
  const short = git(repo, "rev-parse", "--short", since)
  return { name: short, commit: short }
}

/**
 * What changed since the release before: the commits up to `end` that follow it, and the name the
 * notes give it. A build of main follows `since`, the build before, while `end` still contains it.
 */
export function changesSince(
  repo: string,
  end: string,
  options: { releasing?: string; since?: string } = {},
): { previous?: string; commits: Commit[] } {
  const previous = previousBuild(repo, end, options.since) ?? previousRelease(repo, end, options.releasing)
  const log = git(repo, "log", "--no-merges", "--format=%h%x09%s", previous ? `${previous.commit}..${end}` : end)
  const commits = log ? log.split("\n").map(line => {
    const [sha, ...subject] = line.split("\t")
    return { sha: sha!, subject: subject.join("\t") }
  }).filter(({ subject }) => !BOOKKEEPING.test(subject)) : []
  return { previous: previous?.name, commits }
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { releasing: { type: "string" }, since: { type: "string" } },
  })
  const repo = resolve(import.meta.dir, "..")
  const end = positionals[0] ?? "HEAD"
  const { previous, commits } = changesSince(repo, end, values)
  process.stdout.write(releaseNotes(commits, previous))
}

#!/usr/bin/env bun
import { readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { tagOf } from "../packages/contracts/src/distribution"
import { REPOSITORY } from "../packages/contracts/src/repository"
import { VERSION_FILE, channelOf, isRelease, readVersion } from "../packages/contracts/src/version"
import { type Commit, changesSince } from "./release-notes"

/**
 * Closes a release: picks the next version, writes it where it is kept and where it is quoted,
 * commits that and pushes main. It makes no tag and no release. The Tag workflow tags the commit
 * that changed `VERSION`, and the Release workflow builds and publishes what the tag names.
 */

/** The three numbers of a version, first to last. */
const PARTS = ["major", "minor", "patch"] as const
export type Part = (typeof PARTS)[number]

/**
 * How far a set of commits moves the version: one marked breaking (`type!:`) moves the first
 * number, a feature the second, anything else the third.
 */
export function partFor(commits: readonly Commit[]): Part {
  if (commits.some(({ subject }) => /^[a-z]+(\([^)]*\))?!:/.test(subject))) return "major"
  return commits.some(({ subject }) => /^feat(\([^)]*\))?:/.test(subject)) ? "minor" : "patch"
}

export function bumped(version: string, part: Part): string {
  const numbers = version.split(".").map(Number)
  const moved = PARTS.indexOf(part)
  return numbers.map((number, place) => (place < moved ? number : place === moved ? number + 1 : 0)).join(".")
}

/** The version a release gets: the one asked for, by name or by part, or else the one its commits ask for. */
export function nextVersion(current: string, commits: readonly Commit[], asked?: string): string {
  const part = PARTS.find(name => name === asked)
  const next = asked && !part ? asked : bumped(current, part ?? partFor(commits))
  if (!isRelease(next)) throw new Error(`${next} is not a version. A release is named X.Y.Z, or by major, minor or patch.`)
  if (Bun.semver.order(next, current) <= 0) throw new Error(`${next} does not come after ${current}.`)
  return next
}

/** The files that quote the release to a reader, as the address a Nix flake knows it by. */
export const QUOTING = ["README.md", "docs/install.md"] as const

const SLUG = new URL(REPOSITORY).pathname.slice(1)
const QUOTED = new RegExp(`(github:${SLUG}/)(v\\d+\\.\\d+\\.\\d+)`, "g")

/** The releases a text quotes, by their tags. */
export function quoted(text: string): string[] {
  return [...text.matchAll(QUOTED)].map(match => match[2]!)
}

/** `text` with every release it quotes replaced by `version`. */
export function requote(text: string, version: string): string {
  return text.replace(QUOTED, `$1${tagOf(version)}`)
}

/** What a refused release says. It is said as it is, without a stack. */
class Refused extends Error {}

/** The answer to a question whose "no" is for the person to read: a version that cannot be the next one. */
function asking<T>(question: () => T): T {
  try {
    return question()
  } catch (error) {
    throw new Refused((error as Error).message)
  }
}

interface Ran {
  code: number
  out: string
  err: string
}

function run(repo: string, command: string[], limit?: number, env?: Record<string, string>): Ran {
  const done = Bun.spawnSync(command, {
    cwd: repo, stdout: "pipe", stderr: "pipe", stdin: "ignore", timeout: limit,
    env: { ...process.env, ...env },
  })
  return { code: done.exitCode ?? 1, out: done.stdout.toString().trim(), err: done.stderr.toString().trim() }
}

function git(repo: string, ...args: string[]): string {
  const ran = run(repo, ["git", ...args])
  if (ran.code) throw new Error(`git ${args[0]} failed: ${ran.err}`)
  return ran.out
}

/** How long a machine gets to answer git before the other way to GitHub is tried. A person who
 * has to approve a key needs part of a minute; a machine that never asks takes seconds. */
const REMOTE_LIMIT_MS = 60_000

/**
 * A git command that talks to GitHub. It goes the way the checkout is set up to, and when that
 * way is closed, as when a key waits for an approval nobody is there to give, through the
 * GitHub command line's login, which is the same account.
 */
function remote(repo: string, ...args: string[]): string {
  const quiet = { GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=15" }
  const direct = run(repo, ["git", ...args], REMOTE_LIMIT_MS, quiet)
  if (!direct.code) return direct.out
  if (run(repo, ["gh", "auth", "status"]).code) throw new Error(`git ${args[0]} failed: ${direct.err || "no answer from GitHub"}`)
  const through = run(repo, [
    "git",
    "-c", "url.https://github.com/.insteadOf=git@github.com:",
    "-c", "credential.helper=",
    "-c", "credential.helper=!gh auth git-credential",
    ...args,
  ], REMOTE_LIMIT_MS, quiet)
  if (through.code) throw new Error(`git ${args[0]} failed: ${through.err || direct.err}`)
  return through.out
}

/**
 * Why the last build of main that finished would stop a release, or nothing. A release is built
 * by the same workflow as a build of main, so one that failed there fails here, after the tag is
 * already made.
 */
function brokenBuild(repo: string): string | undefined {
  const listed = run(repo, [
    "gh", "run", "list", "--repo", SLUG, "--workflow", "nightly.yml", "--branch", "main", "--limit", "20",
    "--json", "databaseId,status,conclusion,headSha",
  ])
  if (listed.code) {
    console.log("Could not ask GitHub how the last build of main went, so that is not checked.")
    return undefined
  }
  const runs: { databaseId: number; status: string; conclusion: string; headSha: string }[] = JSON.parse(listed.out)
  // A build a newer push replaced says nothing about the code.
  const last = runs.find(one => one.status === "completed" && one.conclusion !== "cancelled" && one.conclusion !== "skipped")
  if (!last || last.conclusion === "success") return undefined
  const jobs = run(repo, [
    "gh", "run", "view", String(last.databaseId), "--repo", SLUG, "--json", "jobs",
    "--jq", '[.jobs[] | select(.conclusion == "failure") | .name] | join(", ")',
  ])
  return `The last build of main that finished, of ${last.headSha.slice(0, 7)}, failed${jobs.out ? `: ${jobs.out}` : ""}.`
}

function release(repo: string, asked: string | undefined, options: { dryRun: boolean; anyway: boolean }) {
  const branch = git(repo, "rev-parse", "--abbrev-ref", "HEAD")
  if (branch !== "main") throw new Refused(`A release is closed on main, and this checkout is on ${branch}.`)
  // Release tags are moved once by their release, so the copies here are replaced.
  remote(repo, "fetch", "--quiet", "origin", "main", "+refs/tags/v*:refs/tags/v*")
  const behind = Number(git(repo, "rev-list", "--count", "HEAD..origin/main"))
  if (behind) throw new Refused(`main on GitHub has ${behind} commit(s) this checkout lacks. Bring them in first.`)

  const current = readVersion(repo)
  if (channelOf(current) !== "stable") throw new Refused(`${VERSION_FILE} holds a nightly's name, ${current}. A checkout holds a release's.`)
  const { previous, commits } = changesSince(repo, "HEAD")
  if (!commits.length) throw new Refused(`Nothing has changed since ${previous}.`)
  const next = asking(() => nextVersion(current, commits, asked))
  const tag = tagOf(next)
  if (remote(repo, "ls-remote", "origin", `refs/tags/${tag}`)) throw new Refused(`${tag} already exists on GitHub.`)

  const written = [VERSION_FILE, ...QUOTING]
  const pending = git(repo, "status", "--porcelain", "--", ...written)
  if (pending) throw new Refused(`These files hold changes that are not committed, and the release writes them:\n${pending}`)
  const others = git(repo, "status", "--porcelain").split("\n").filter(Boolean).length

  const named = asked !== undefined && !PARTS.some(part => part === asked)
  console.log(`Release ${next}, after ${current}.`)
  console.log(`${commits.length} commit(s) since ${previous ?? "the first one"}. ${named ? "The version was named." : `The ${asked ?? partFor(commits)} number moves${asked ? ", as asked" : ""}.`}`)
  if (others) console.log(`${others} other changed file(s) stay uncommitted and are not in this release.`)
  const broken = brokenBuild(repo)
  if (broken) {
    console.log(broken)
    if (!options.anyway) {
      throw new Refused("A release is built the same way and would stop at the same step, with its tag already made. Fix the build first, or pass --anyway.")
    }
  }
  if (options.dryRun) {
    console.log(`Dry run: nothing was written. It would set ${written.join(", ")} to ${next}, commit and push main.`)
    return
  }

  writeFileSync(join(repo, VERSION_FILE), `${next}\n`)
  for (const file of QUOTING) {
    const path = join(repo, file)
    writeFileSync(path, requote(readFileSync(path, "utf8"), next))
  }
  git(repo, "add", "--", ...written)
  git(repo, "commit", "--quiet", "-m", `chore(release): ${next}`, "--", ...written)
  const commit = git(repo, "rev-parse", "--short", "HEAD")
  try {
    remote(repo, "push", "--quiet", "origin", "main")
  } catch (error) {
    throw new Refused(`${commit} sets the version to ${next}, but it was not pushed: ${(error as Error).message}\nPush main to start the release.`)
  }
  console.log(`Pushed ${commit}. GitHub now tags it ${tag}, builds every installer and publishes the release.`)
  console.log(`Watch it: ${REPOSITORY}/actions`)
  console.log(`The release will be at: ${REPOSITORY}/releases/tag/${tag}`)
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: { "dry-run": { type: "boolean" }, anyway: { type: "boolean" } },
  })
  try {
    if (positionals.length > 1) throw new Refused("Usage: close-release.ts [<version> | major | minor | patch] [--dry-run] [--anyway]")
    release(resolve(import.meta.dir, ".."), positionals[0], { dryRun: !!values["dry-run"], anyway: !!values.anyway })
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    console.error(error.message)
    process.exitCode = 1
  }
}

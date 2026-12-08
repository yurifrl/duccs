import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { join, resolve, sep } from "node:path"

import { GIT_FETCH_TIMEOUT_MS, type MarketEntrySource } from "@duck/contracts"

/**
 * Where a fetched source lands (§9): the tree at one commit, and the commit it
 * resolved to. `path` is the entry's folder inside that tree.
 */
export interface Fetched {
  dir: string
  commit: string
}

export interface FetchOptions {
  /**
   * Re-resolve the ref instead of trusting the cached commit. A catalog pins a
   * commit, so its sources never need this; a pasted link or a refresh does, and
   * that is the only place an update can appear (§9).
   */
  refresh?: boolean

  /**
   * How long one `git` call may take before it is killed, in ms. The contract's limit
   * is the default; a test names its own so the bound is reached in a blink (§9).
   */
  timeoutMs?: number
}

const CACHE_DIR = "src"

/** Where one source's tree is cached, keyed by the pair the catalog pins (§9). */
export function cacheDirFor(marketDir: string, source: MarketEntrySource): string {
  const key = createHash("sha256").update(`${source.git}\n${source.ref}`).digest("hex").slice(0, 16)
  return join(marketDir, CACHE_DIR, key)
}

/** Where one source's whole tree sits, and the commit it resolved to (§9). */
export interface FetchedTree {
  root: string
  commit: string
}

/**
 * Materializes one source's tree at its pinned commit. A cache hit is a hit:
 * the commit is written only after a checkout, so a half-fetched tree is never
 * served (§9).
 */
export async function fetchTree(
  source: MarketEntrySource,
  marketDir: string,
  options: FetchOptions = {},
): Promise<FetchedTree> {
  if (source.git.startsWith("-")) throw new Error(`not a git address: ${source.git}`)
  const folder = folderAt(source.git)
  if (folder !== undefined && !existsSync(join(folder, ".git"))) {
    return materializeFolder(source, folder, marketDir)
  }

  const cache = cacheDirFor(marketDir, source)
  const repo = join(cache, "repo")
  const stamp = join(cache, "commit")

  if (options.refresh !== true && existsSync(stamp) && existsSync(repo)) {
    const commit = readFileSync(stamp, "utf8").trim()
    if (commit !== "") return { root: repo, commit }
  }

  rmSync(cache, { recursive: true, force: true })
  mkdirSync(cache, { recursive: true })
  const limit = options.timeoutMs ?? GIT_FETCH_TIMEOUT_MS
  await run(["clone", "--quiet", "--no-tags", "--", source.git, repo], undefined, limit)
  await run(["checkout", "--quiet", source.ref], repo, limit)
  const commit = await run(["rev-parse", "HEAD"], repo, limit)
  writeFileSync(stamp, commit)
  return { root: repo, commit }
}

/**
 * Materializes one source and resolves the folder or file the entry names
 * inside it. A duck entry names its spec file; a skill and a plugin name a
 * folder; a missing path means the tree's root is the entry (§9).
 */
export async function fetchSource(
  source: MarketEntrySource,
  marketDir: string,
  options: FetchOptions = {},
): Promise<Fetched> {
  const tree = await fetchTree(source, marketDir, options)
  const dir = insideTree(tree.root, source.path)
  if (!existsSync(dir)) {
    throw new Error(`${source.git} at ${tree.commit} has no ${source.path ?? "."}`)
  }
  return { dir, commit: tree.commit }
}

/**
 * A folder that is not a repository is copied and identified by the digest of
 * its bytes, so a local install still names the exact tree it installed (§9).
 * The digest is recomputed on every call; only a changed tree is copied again.
 */
function materializeFolder(
  source: MarketEntrySource,
  folder: string,
  marketDir: string,
): FetchedTree {
  const cache = cacheDirFor(marketDir, source)
  const repo = join(cache, "repo")
  const stamp = join(cache, "commit")
  const digest = treeDigest(folder)

  if (existsSync(stamp) && readFileSync(stamp, "utf8").trim() === digest && existsSync(repo)) {
    return { root: repo, commit: digest }
  }

  rmSync(cache, { recursive: true, force: true })
  mkdirSync(cache, { recursive: true })
  cpSync(folder, repo, { recursive: true })
  rmSync(join(repo, ".git"), { recursive: true, force: true })
  writeFileSync(stamp, digest)
  return { root: repo, commit: digest }
}

/** One folder's bytes as one id: every relative path and its content, in path order. */
export function treeDigest(folder: string): string {
  const hash = createHash("sha256")
  for (const path of walk(folder)) {
    hash.update(path)
    hash.update("\0")
    const file = join(folder, path)
    if (statSync(file).isFile()) hash.update(readFileSync(file))
    hash.update("\0")
  }
  return hash.digest("hex")
}

/** Every file under one folder, relative and slash-separated, sorted (§9). */
export function walk(folder: string): string[] {
  const found: string[] = []
  const visit = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (entry.name === ".git") continue
      const next = prefix === "" ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) visit(join(dir, entry.name), next)
      else found.push(next)
    }
  }
  visit(folder, "")
  return found
}

function folderAt(git: string): string | undefined {
  const stats = statSync(git, { throwIfNoEntry: false })
  return stats?.isDirectory() === true ? resolve(git) : undefined
}

/** A path inside the fetched tree, refusing one that climbs out of it (§9). */
export function insideTree(repo: string, path: string | undefined): string {
  const root = resolve(repo)
  if (path === undefined) return root
  const dir = resolve(root, path)
  if (dir !== root && !dir.startsWith(`${root}${sep}`)) {
    throw new Error(`the entry's path leaves its source: ${path}`)
  }
  return dir
}

/**
 * One `git` run, waited on rather than blocked on: the core keeps answering while a source
 * clones, and one that stops answering is killed at the fetch limit instead of holding the
 * install open forever (§9). The run gets a process group of its own so the kill reaches what
 * git started as well as git, and the limit settles the wait even if a killed helper's pipes
 * stay open (§9).
 */
async function run(args: readonly string[], cwd: string | undefined, limitMs: number): Promise<string> {
  const child = spawn("git", [...args], {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  })
  let stdout = ""
  let stderr = ""
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString()
  })
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString()
  })

  // The end of the run as one value: an exit code, a spawn that never started, or the limit.
  const ended = Promise.withResolvers<{ code: number | null } | { error: Error }>()
  child.on("close", (code) => ended.resolve({ code }))
  child.on("error", (error) => ended.resolve({ error }))

  const deadline = Promise.withResolvers<"timeout">()
  const timer = setTimeout(() => {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL")
    } catch {
      // Its group is already gone, so signal git itself and let the wait end.
      child.kill("SIGKILL")
    }
    deadline.resolve("timeout")
  }, limitMs)

  // A timer that outlived its call would signal a pid the OS has since given to someone else,
  // so it is cleared on every way out of the wait, not only the happy one.
  const end = await Promise.race([ended.promise, deadline.promise]).finally(() => clearTimeout(timer))
  if (end === "timeout") throw new Error(`git ${args[0]} failed: no answer within ${limitMs} ms`)
  if ("error" in end) throw new Error(`git ${args[0]} failed: ${end.error.message}`)
  if (end.code !== 0) {
    const reason = stderr.trim().split("\n").at(-1) ?? `git exited ${end.code}`
    throw new Error(`git ${args[0]} failed: ${reason}`)
  }
  return stdout.trim()
}

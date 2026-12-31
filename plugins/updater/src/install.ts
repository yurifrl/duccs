import { randomUUID } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"

import { type AppUpdate, CommandError } from "@duck/contracts"
import {
  UPDATE_PUBLIC_KEY, type UpdateFeed, UpdateFeedSchema, cliKey, feedUrl, hostTarget,
} from "@duck/contracts/distribution"
import { RELEASES, verifiedRelease } from "@duck/contracts/release"
import { channelOf, readVersion } from "@duck/contracts/version"

import { signedBy } from "./minisign"

/**
 * An installed command line is a folder of generations and one link, `current`, naming the
 * generation the program starts from. Updating it adds a generation and moves the link: the
 * processes already running keep the files they started with, and the next start is the new
 * build. `install.sh` lays that folder out, and only a copy laid out that way replaces itself.
 */
export const CURRENT = "current"

/** The folder the program running this code was started from, with its plugins and web release:
 * three folders above this file, in a checkout and in every bundle a build makes. */
export const THIS_COPY = resolve(import.meta.dir, "../../..")

/** How many generations an install keeps: the new one, the one still running, and one before. */
const KEPT = 3

const WAITING = "It is installed and starts the next time DUCCS does."

export interface UpdaterOptions {
  /** The folder this process's program, plugins and web release sit in. */
  bundle: string
  /** The key a build must be signed with. A test signs with its own. */
  publicKey?: string
  /** How the feed and the build are fetched. A test serves both from memory. */
  fetch?: (url: string) => Promise<Response>
}

/** The folder install.sh made around `bundle`, or nothing when something else laid the bundle
 * out: a checkout, the desktop app, a package manager. */
function installRoot(bundle: string): string | undefined {
  const releases = dirname(bundle)
  if (basename(releases) !== RELEASES) return undefined
  try {
    return lstatSync(join(dirname(releases), CURRENT)).isSymbolicLink() ? dirname(releases) : undefined
  } catch {
    return undefined
  }
}

export function createUpdater({ bundle, publicKey = UPDATE_PUBLIC_KEY, fetch: get = fetch }: UpdaterOptions) {
  const root = installRoot(bundle)
  const running = readVersion(bundle)
  const key = cliKey(hostTarget())

  async function feed(): Promise<UpdateFeed> {
    const reply = await get(feedUrl(channelOf(running)))
    if (!reply.ok) throw new CommandError("unavailable", `The update feed answered ${reply.status}.`)
    return UpdateFeedSchema.parse(await reply.json())
  }

  /** The version the install starts next, which is ahead of the one running after an update. */
  function waiting(install: string): string {
    return readVersion(realpathSync(join(install, CURRENT)))
  }

  /** The build that replaces this copy, or nothing: it is the newest, or it is not ours to replace. */
  async function check(): Promise<AppUpdate | null> {
    if (!root) return null
    const { version, notes, platforms } = await feed()
    const next = waiting(root)
    if (platforms[key] && Bun.semver.order(version, next) > 0) return { version, current: running, notes }
    if (Bun.semver.order(next, running) > 0) return { version: next, current: running, notes: "", blocked: WAITING }
    return null
  }

  /** Installs the build the feed names and returns its version. The archive is checked against
   * the key before anything is unpacked, and what it unpacks to against its own inventory and
   * against the version the feed gave, so a feed cannot pass an old build off as a new one. */
  async function install(): Promise<string> {
    if (!root) throw new CommandError("refused", "This copy of DUCCS is updated by whatever installed it.")
    const { version, platforms } = await feed()
    const entry = platforms[key]
    if (!entry || Bun.semver.order(version, waiting(root)) <= 0) {
      throw new CommandError("refused", "This is the newest build.")
    }
    const releases = join(root, RELEASES)
    const work = mkdtempSync(join(releases, ".incoming-"))
    try {
      const archive = join(work, "build.tar.gz")
      const reply = await get(entry.url)
      if (!reply.ok) throw new CommandError("unavailable", `The build could not be downloaded: ${reply.status}.`)
      await Bun.write(archive, reply)
      if (!await signedBy(publicKey, entry.signature, archive)) {
        throw new CommandError("refused", "The build's signature does not match. Nothing was installed.")
      }
      mkdirSync(join(work, RELEASES))
      const unpack = Bun.spawn(["tar", "-xzf", archive, "-C", join(work, RELEASES)], { stdout: "ignore", stderr: "ignore" })
      const failed = await unpack.exited
      // The archive holds one folder, named by the generation inside it.
      const [id, ...others] = readdirSync(join(work, RELEASES))
      if (failed || !id || others.length) {
        throw new CommandError("refused", "The build could not be unpacked. Nothing was installed.")
      }
      const unpacked = await verifiedRelease(work, id)
      if (readVersion(unpacked.dir) !== version) {
        throw new CommandError("refused", "The build is not the version the feed named. Nothing was installed.")
      }
      if (!existsSync(join(releases, id))) renameSync(unpacked.dir, join(releases, id))
      // A link is replaced in one step, so no start ever finds the install without one.
      const link = join(root, CURRENT)
      const moved = `${link}.${randomUUID()}`
      symlinkSync(join(RELEASES, id), moved)
      renameSync(moved, link)
      prune(releases, [id, basename(bundle)])
      return version
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }

  /** Whether this copy replaces itself. A checkout, the desktop app and a copy a package
   * manager installed are replaced by whatever put them there. */
  const owned = root !== undefined
  return { running, owned, check, install }
}

export type Updater = ReturnType<typeof createUpdater>

/** Removes the oldest generations beyond the ones an install keeps. `needed` are never removed:
 * one was just installed, and this process is reading the other. */
function prune(releases: string, needed: readonly string[]) {
  const others = readdirSync(releases)
    .filter(name => !name.startsWith(".") && !needed.includes(name))
    .map(name => ({ name, at: statSync(join(releases, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)
  for (const { name } of others.slice(Math.max(0, KEPT - new Set(needed).size))) {
    rmSync(join(releases, name), { recursive: true, force: true })
  }
}

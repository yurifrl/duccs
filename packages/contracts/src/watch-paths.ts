import { statSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, resolve, sep } from "node:path"

import type { RoomWatch } from "./room"

/**
 * Watch lists name files anywhere on the computer (§7). An entry is an absolute
 * path — a file, a folder whose whole subtree it covers, or a glob — and every
 * path the watcher, a change record and the wire names is absolute and
 * `/`-separated. A list is compiled once per version: the watcher asks the same
 * rules about every file-system event, so compiling per event would put a glob
 * construction on the hottest path in the plugin.
 *
 * This lives in contracts, on its own export, because both plugins compile the
 * same lists — the watcher to see saves, the capabilities to answer a read or a
 * search — and neither may import the other. It is not on the root export: that
 * one is bundled for the browser, and this module reads the disk.
 */

const MAGIC = /[*?[\]{}!]/

/** The home folder `~/` expands to. */
const HOME = homedir()

/**
 * One entry as it is stored: absolute and `/`-separated, trailing slashes trimmed
 * and `..` flattened. `~/` is the home folder, and anything else relative is taken
 * from the project root, so a client that still sends the old form keeps working (§7).
 */
export function normalizeWatchPath(projectRoot: string, entry: string): string | undefined {
  const trimmed = entry.trim().replace(/\/+$/, "")
  if (trimmed === "") return undefined
  const absolute =
    trimmed === "~" || trimmed.startsWith("~/")
      ? resolve(HOME, trimmed.slice(2))
      : resolve(projectRoot, trimmed)
  // The wire is always `/`-separated, whatever the platform joined the path with.
  return sep === "/" ? absolute : absolute.split(sep).join("/")
}

/** Whether an entry names a folder on disk; a path that is not there yet names a file. */
function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** One entry, compiled: where it lives on disk, and what it matches below there. */
interface Rule {
  /** The folder the OS watcher watches and a scan walks: the entry's static prefix. */
  base: string
  /** The glob below `base`, so a match and a scan test exactly the same paths. */
  glob: Bun.Glob
  /** The folder whose whole subtree the entry names, when the entry is one. */
  folder?: string
  /** Whether anything below `base` can match, so a watcher on it must be recursive. */
  recursive: boolean
}

/** A compiled watch list: what it matches, what it scans, and where its watchers go. */
export interface WatchRules {
  matches(path: string): boolean
  /**
   * The folder a watched path sits in, or nothing when the list does not watch it:
   * what a read is contained in before it opens anything (§7).
   */
  enclosing(path: string): string | undefined
  /** The globs a scan walks, each from the folder it is written under. */
  scans: readonly { base: string; glob: Bun.Glob }[]
  /** Every folder an OS watcher is wanted on, and whether it must be recursive. */
  folders: Map<string, boolean>
}

/** What one entry names, or nothing when it is not an absolute path (§7). */
function compile(entry: string): Rule | undefined {
  if (!isAbsolute(entry)) return undefined
  if (isFolder(entry)) {
    return { base: entry, glob: new Bun.Glob("**"), folder: entry, recursive: true }
  }
  // A file entry is scanned as its own name and watched through its parent; a glob
  // is watched through the folder before its first magic segment, which is the
  // deepest folder every path it can match sits under.
  const segments = entry.split("/")
  const magic = segments.findIndex((segment) => MAGIC.test(segment))
  const cut = magic === -1 ? segments.length - 1 : magic
  const base = segments.slice(0, cut).join("/") || "/"
  const source = segments.slice(cut).join("/")
  return { base, glob: new Bun.Glob(source), recursive: source === "**" || source.includes("/") }
}

/** The path below `base`, or nothing when it is not under it. */
function below(base: string, path: string): string | undefined {
  if (base === "/") return path.startsWith("/") ? path.slice(1) : undefined
  if (path === base) return ""
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : undefined
}

/** Compiles one watch list, or answers no to every path when it is empty (§7). */
export function watchRules(entries: readonly string[]): WatchRules {
  const rules: Rule[] = []
  for (const entry of entries) {
    const compiled = compile(entry)
    if (compiled) rules.push(compiled)
  }
  const folders = new Map<string, boolean>()
  for (const rule of rules) {
    folders.set(rule.base, (folders.get(rule.base) ?? false) || rule.recursive)
  }

  /** The first entry that covers one path, which is the one a match and a read both test. */
  function ruleFor(path: string): Rule | undefined {
    for (const rule of rules) {
      if (rule.folder !== undefined && (path === rule.folder || path.startsWith(`${rule.folder}/`))) {
        return rule
      }
      const rest = below(rule.base, path)
      if (rest !== undefined && rule.glob.match(rest)) return rule
    }
    return undefined
  }

  return {
    matches: (path) => ruleFor(path) !== undefined,
    enclosing: (path) => ruleFor(path)?.base,
    scans: rules.map((rule) => ({ base: rule.base, glob: rule.glob })),
    folders,
  }
}

/** One room's rules, in room order; what a file-system event is tested against. */
export interface RoomWatchRules {
  roomId: string
  rules: WatchRules
}

/** Every room's rules, in room order (§4). */
export function roomRules(lists: readonly RoomWatch[]): RoomWatchRules[] {
  return lists.map((list) => ({ roomId: list.roomId, rules: watchRules(list.watch.paths) }))
}

/** The rooms whose compiled watch list covers one path, in room order (§4 step 7). */
export function roomsMatching(rooms: readonly RoomWatchRules[], path: string): string[] {
  const matched: string[] = []
  for (const room of rooms) if (room.rules.matches(path)) matched.push(room.roomId)
  return matched
}

/** Every file the rules name, absolute and sorted, at most `limit`; what a scan starts with. */
export async function scanFiles(rules: WatchRules, limit: number): Promise<string[]> {
  const found = new Set<string>()
  for (const scan of rules.scans) {
    try {
      for await (const path of scan.glob.scan({ cwd: scan.base, onlyFiles: true, dot: false })) {
        const relative = sep === "/" ? path : path.split(sep).join("/")
        found.add(scan.base === "/" ? `/${relative}` : `${scan.base}/${relative}`)
        if (found.size >= limit) return [...found].sort()
      }
    } catch {
      // A folder that is not there yet names no file yet; it is watched, not scanned (§4).
      continue
    }
  }
  return [...found].sort()
}

/** Whether a path names the app's own `.rubber-duck` folder, at any depth (§12). */
export function isInternal(path: string): boolean {
  return path.split("/").includes(".rubber-duck")
}

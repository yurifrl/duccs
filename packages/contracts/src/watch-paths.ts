import { statSync } from "node:fs"
import { lstat, readdir, realpath } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, isAbsolute, resolve, sep } from "node:path"

import type { RoomWatch, WatchEntryKind } from "./room"
import { containsPath, watchedIn, workspaceForPath, type ChannelWorkspace, type Workspace, type WorkspaceEntry } from "./workspace"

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
 * One entry as the app stores it: absolute and `/`-separated, trailing slashes trimmed
 * and `..` flattened. `~/` is the home folder; an entry that is still relative names no
 * place on this computer, so it is refused rather than guessed at (§7).
 */
export function normalizeWatchPath(entry: string): string | undefined {
  const trimmed = entry.trim().replace(/\/+$/, "")
  if (trimmed === "") return undefined
  const expanded =
    trimmed === "~" || trimmed.startsWith("~/") ? resolve(HOME, trimmed.slice(2)) : trimmed
  if (!isAbsolute(expanded)) return undefined
  const absolute = resolve(expanded)
  // The wire is always `/`-separated, whatever the platform joined the path with.
  return sep === "/" ? absolute : absolute.split(sep).join("/")
}

/** Whether an entry names a folder on disk; a path that is not there yet names a file. */
export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * What one stored entry names, read the way the watcher reads it (§7): a folder whose whole
 * subtree it covers, a pattern with magic in it, or one file. The one place that answers this,
 * so the tree and the watch itself can never disagree.
 */
export function watchEntryKind(entry: string): WatchEntryKind {
  if (isFolder(entry)) return "folder"
  return entry.split("/").some((segment) => MAGIC.test(segment)) ? "glob" : "file"
}

/**
 * The folder an entry is grouped under in the files tab (§6): a file's own folder, a folder's
 * parent, and a glob's static prefix — the part before the first segment that matches anything, so
 * a `~/src` glob with a star in it reads as `~/src` rather than as a folder called `**`.
 */
export function entryFolder(entry: string): string {
  const segments = entry.split("/")
  const pattern = segments.findIndex((segment) => MAGIC.test(segment))
  const kept = (pattern < 0 ? segments.slice(0, -1) : segments.slice(0, pattern)).join("/")
  return kept === "" ? "/" : kept
}

/** One entry, compiled: where it lives on disk, and what it matches below there. */
interface Rule {
  /** The original entry, including the pattern when several share the same base. */
  entry: string
  /** The folder the OS watcher watches and a scan walks: the entry's static prefix. */
  base: string
  /** The glob below `base`, so a match and a scan test exactly the same paths. */
  glob: Bun.Glob
  /** The folder whose whole subtree the entry names, when the entry is one. */
  folder?: string
  /** Whether anything below `base` can match, so a watcher on it must be recursive. */
  recursive: boolean
  /** The dot-named segments the entry spells out: only those are watched below it (§7). */
  dots: readonly Bun.Glob[]
  /**
   * The place the entry named that was not on disk when the list was compiled: a folder
   * appearing there changes what the entry means, so the list is compiled again (§4).
   */
  absent?: string
}

/** A compiled watch list: what it matches, what it scans, and where its watchers go. */
export interface WatchRules {
  /** Explicit workspace files have exact names even if they contain glob metacharacters. */
  marked: ReadonlyMap<string, string>
  workspace(path: string): ChannelWorkspace | undefined
  matches(path: string): boolean
  /**
   * The folder a watched path sits in, or nothing when the list does not watch it:
   * what a read is contained in before it opens anything (§7).
   */
  enclosing(path: string): string | undefined
  /** The first loose watch entry that authorizes this path. */
  entry(path: string): string | undefined
  /** The globs a scan walks, each from the folder it is written under. */
  scans: readonly { base: string; glob: Bun.Glob; dots: readonly Bun.Glob[]; workspace?: ChannelWorkspace }[]
  /** Every folder an OS watcher is wanted on, and whether it must be recursive. */
  folders: Map<string, boolean>
  /**
   * Whether a folder has appeared where an entry named a place that was not on disk: the entry
   * that meant a file, or a glob over nothing, now means its whole subtree (§4).
   */
  needsRebuild(): boolean
}

/** What one entry names, or nothing when it is not an absolute path (§7). */
function compile(entry: string): Rule | undefined {
  if (!isAbsolute(entry)) return undefined
  const stat = statSync(entry, { throwIfNoEntry: false })
  if (stat?.isDirectory() === true) {
    return { entry, base: entry, glob: new Bun.Glob("**"), folder: entry, recursive: true, dots: [] }
  }
  // A file entry is scanned as its own name and watched through its parent; a glob
  // is watched through the folder before its first magic segment, which is the
  // deepest folder every path it can match sits under.
  const segments = entry.split("/")
  const magic = segments.findIndex((segment) => MAGIC.test(segment))
  const cut = magic === -1 ? segments.length - 1 : magic
  const base = segments.slice(0, cut).join("/") || "/"
  const source = segments.slice(cut).join("/")
  // A place that is not on disk yet may be a folder later, and then the entry means a subtree:
  // the entry itself when it names one path, or the static prefix a glob sits under (§4).
  const place = magic === -1 ? entry : base
  const absent = (magic === -1 ? stat !== undefined : isFolder(base)) ? undefined : place
  return {
    entry,
    base,
    glob: new Bun.Glob(source),
    recursive: source === "**" || source.includes("/"),
    // Only a dot the entry spells out itself is watched below it (§7).
    dots: source
      .split("/")
      .filter((segment) => segment.startsWith("."))
      .map((segment) => new Bun.Glob(segment)),
    ...(absent === undefined ? {} : { absent }),
  }
}

/** The part of `path` strictly below `base`, or nothing when it is `base` itself or outside it. */
function below(base: string, path: string): string | undefined {
  if (base === "/") return path.length > 1 && path.startsWith("/") ? path.slice(1) : undefined
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : undefined
}

/**
 * Whether every dot-named part of a matched path is one the entry spells out: a file or folder
 * below a folder entry or a glob is watched only when the entry names that dot itself (§7).
 */
function dotSpelled(dots: readonly Bun.Glob[], rest: string): boolean {
  for (const segment of rest.split("/")) {
    // `.` and `..` are places, not names: a path is one or it is not, whatever it points at.
    if (segment === "." || segment === "..") continue
    if (!segment.startsWith(".")) continue
    if (!dots.some((glob) => glob.match(segment))) return false
  }
  return true
}

function matchesFile(rule: Rule, path: string): boolean {
  const rest = below(rule.base, path)
  return rest !== undefined && dotSpelled(rule.dots, rest) && rule.glob.match(rest)
}

/** Pattern prefixes that can name a directory with a matching file below it.
 * Keep each unfinished brace alternative separate. Completed alternatives,
 * character classes, wildcards and globstars are matched by Bun as in the scan. */
function* directoryPatterns(source: string): Generator<string> {
  let prefix = ""
  const braces: { start: number; parent: string }[] = []
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    const brace = braces.at(-1)
    if (char === "\\") {
      prefix += source.slice(i, i + 2)
      i++
    } else if (char === "{") {
      braces.push({ start: i, parent: prefix })
    } else if (brace && char === ",") {
      prefix = brace.parent
    } else if (brace && char === "}") {
      prefix = brace.parent + source.slice(brace.start, i + 1)
      braces.pop()
    } else {
      if (char === "/") yield prefix
      prefix += char
    }
  }
  if (prefix === "**" || prefix.endsWith("/**")) yield prefix
}

/** Compiles one watch list, or answers no to every path when it is empty (§7). */
export function watchRules(
  entries: readonly string[],
  workspaces: readonly ChannelWorkspace[] = [],
): WatchRules {
  const rules: Rule[] = []
  for (const entry of entries) {
    const compiled = compile(entry)
    if (compiled) rules.push(compiled)
  }
  const folders = new Map<string, boolean>()
  const marked = new Map<string, string>()
  const scans: WatchRules["scans"][number][] = rules.map(({ base, glob, dots }) => ({ base, glob, dots }))
  for (const workspace of workspaces) {
    for (const { path, kind, enabled } of workspace.watches) {
      if (!enabled) continue
      if (kind === "dir") {
        // Recursion is opt-in at exactly this directory. Literal names are never parsed as globs.
        folders.set(path, true)
        scans.push({ base: path, glob: new Bun.Glob("**"), dots: [], workspace })
      } else {
        marked.set(path, workspace.root)
        if (!folders.has(dirname(path))) folders.set(dirname(path), false)
      }
    }
  }
  for (const rule of rules) {
    folders.set(rule.base, (folders.get(rule.base) ?? false) || rule.recursive)
  }

  /** The first entry that covers one path, which is the one a match and a read both test. */
  function ruleFor(path: string): Rule | undefined {
    return rules.find((rule) => matchesFile(rule, path))
  }

  const workspace = (path: string) => workspaceForPath(workspaces, path)
  function enclosing(path: string) {
    const folder = workspace(path)
    if (folder) return watchedIn(folder, path) ? folder.root : undefined
    return ruleFor(path)?.base
  }

  return {
    marked, workspace, enclosing, scans,
    entry: (path) => ruleFor(path)?.entry,
    matches: (path) => enclosing(path) !== undefined,
    folders,
    needsRebuild: () => rules.some((rule) => rule.absent !== undefined && isFolder(rule.absent)),
  }
}

/** One room's rules, in room order; what a file-system event is tested against. */
export interface RoomWatchRules {
  roomId: string
  rules: WatchRules
}

/** Every room's rules, in room order (§4). */
export function roomRules(lists: readonly RoomWatch[]): RoomWatchRules[] {
  return lists.map((list) => ({ roomId: list.roomId, rules: watchRules(list.watch.paths, list.workspaces) }))
}

/** The rooms whose compiled watch list covers one path, in room order (§4 step 7). */
export function roomsMatching(rooms: readonly RoomWatchRules[], path: string): string[] {
  const matched: string[] = []
  for (const room of rooms) if (room.rules.matches(path)) matched.push(room.roomId)
  return matched
}

/** Whether a path is inside the app's own data folder, which no watch or read may touch (§12). */
export const isInternal = containsPath

/** An older rule cannot grant access or start a recursive watcher over a linked root. */
export function overlapsWorkspace(entry: string, linked: readonly ChannelWorkspace[]): boolean {
  if (!linked.length) return false
  const rule = compile(entry)
  if (!rule) return false
  const directories = linked.flatMap(({ root, kind }) => {
    if (kind !== "dir") return []
    const rest = below(rule.base, root)
    return rest !== undefined && dotSpelled(rule.dots, rest) ? [rest] : []
  })
  for (const { root, kind } of linked) {
    if (kind === "file" ? matchesFile(rule, root) : containsPath(root, rule.base)) return true
  }
  if (!rule.recursive || !directories.length) return false
  if (rule.folder) return true
  for (const pattern of directoryPatterns(below(rule.base, entry) ?? "")) {
    const glob = new Bun.Glob(pattern)
    if (directories.some((dir) => glob.match(dir))) return true
  }
  return false
}

/**
 * Every file the rules name, absolute and sorted, at most `limit`; what a scan starts with. A
 * dot-named file is one only when its entry spells the dot out (§7), and the app's own data
 * folder is never among them, so no baseline, catch-up or search records it (§12).
 */
export async function scanFiles(
  rules: WatchRules,
  dataDir: string,
  limit: number,
): Promise<string[]> {
  const found = new Set<string>()
  // A marked path is a point lookup. Never scan its parent or interpret its name as a glob.
  for (const path of rules.marked.keys()) {
    if (isInternal(dataDir, path)) continue
    try {
      if (statSync(path).isFile()) found.add(path)
    } catch {
      // A missing file can reappear after a later save.
    }
    if (found.size >= limit) return [...found].sort()
  }
  for (const scan of rules.scans) {
    try {
      if (scan.workspace && "refusal" in await workspacePath(scan.workspace, scan.base, dataDir)) continue
      // Dot entries are walked only for a rule that spells one out, which is the only way one can
      // match; every other rule gets the cheap scan that never enters a dot folder (§7).
      for await (const path of scan.glob.scan({
        cwd: scan.base,
        onlyFiles: true,
        dot: scan.dots.length > 0,
      })) {
        const relative = sep === "/" ? path : path.split(sep).join("/")
        if (!dotSpelled(scan.dots, relative)) continue
        const absolute = scan.base === "/" ? `/${relative}` : `${scan.base}/${relative}`
        if (isInternal(dataDir, absolute)) continue
        if (scan.workspace && !watchedIn(scan.workspace, absolute)) continue
        found.add(absolute)
        if (found.size >= limit) return [...found].sort()
      }
    } catch {}
  }
  return [...found].sort()
}

/**
 * Every file one entry covers, absolute and sorted: a file entry is itself, a folder its subtree,
 * a glob what it matches (§4, §7). The app's own data folder is never among them (§12).
 */
export async function entryFiles(entry: string, dataDir: string): Promise<string[]> {
  return scanFiles(watchRules([entry]), dataDir, Number.POSITIVE_INFINITY)
}

/** Is `child` the folder `parent` itself, or inside it? Both sides must already be absolute. */
function within(parent: string, child: string): boolean {
  return child === parent || child.startsWith(`${parent}${sep}`)
}

/**
 * The real folder of the deepest part of `absolute` that exists, so a path that is not created yet
 * can still be checked: `/work/notes/day-1.md` may not exist, but `/work` does (§7).
 */
export async function realOfDeepest(absolute: string): Promise<{ path: string; real: string } | undefined> {
  let at = absolute
  let retrying = false
  for (;;) {
    try {
      return { path: at, real: await realpath(at) }
    } catch (error) {
      if (retrying || (error as NodeJS.ErrnoException).code !== "ENOENT") return undefined
      try {
        if ((await lstat(at)).isSymbolicLink()) return undefined
        // A regular entry appeared, or another hard link disappeared during
        // resolution. Retry this name once. Never walk above an existing entry.
        retrying = true
        continue
      } catch (missing) {
        if ((missing as NodeJS.ErrnoException).code !== "ENOENT") return undefined
      }
      const up = dirname(at)
      if (up === at) return undefined
      at = up
    }
  }
}

/**
 * One path confined to `root`, or `undefined` when it leaves it (§7). `..` is flattened
 * first, then the deepest folder on the way that exists is resolved: a symlink inside the root
 * would otherwise carry a read or a write out of it, and the prefix check would never see that.
 */
export async function containPath(
  root: string,
  sub: string,
): Promise<{ absolute: string } | undefined> {
  const base = resolve(root)
  const absolute = resolve(base, sub)
  if (!within(base, absolute)) return undefined

  // A root that is gone takes every path under it with it; callers report the missing file.
  let realBase: string
  try {
    realBase = await realpath(base)
  } catch {
    return undefined
  }
  const deepest = await realOfDeepest(absolute)
  return deepest && within(realBase, deepest.real) ? { absolute } : undefined
}

/** One path a watch list opens: where it is, or the sentence that refused it (§7, §10). */
export type WatchedPath = { absolute: string } | { refusal: string }

/** Browsing and editing use attached roots, independently of the watcher's exact-file rules. */
export interface FileAccess {
  enclosing(path: string): string | undefined
  workspaces?: readonly ChannelWorkspace[]
}

export function fileAccess(paths: readonly string[], workspaces: readonly ChannelWorkspace[]) {
  const { enclosing, entry } = watchRules(paths)
  return { enclosing, entry, workspaces }
}

/** Case folding and hard links can change the spelling returned by realpath.
 * Check each differing component for a symlink, up to the first canonical parent. */
async function directEntry({ path, real }: { path: string; real: string }) {
  try {
    while (path !== real) {
      if ((await lstat(path)).isSymbolicLink()) return false
      const parent = dirname(path)
      if (parent === path) return false
      path = parent
      real = await realpath(parent)
    }
    return true
  } catch {
    return false
  }
}

/** An individual attachment grants one filename, even if that path later becomes a directory. */
export async function workspacePath(
  attachment: Pick<Workspace, "kind" | "root">,
  path: string,
  dataDir: string,
): Promise<WatchedPath> {
  const absolute = resolve(path)
  const single = attachment.kind === "file"
  const root = single ? dirname(attachment.root) : attachment.root
  if (single ? absolute !== attachment.root || isFolder(absolute) : !within(root, absolute)) {
    return { refusal: "Choose a path inside this workspace." }
  }
  if (isInternal(dataDir, absolute)) return { refusal: "The Duccs data folder is private." }
  if (!isFolder(root)) return { refusal: "Workspace folder missing or unavailable: " + root }
  const actual = await realOfDeepest(absolute)
  if (!actual || !within(root, actual.real) || isInternal(dataDir, actual.real) || !(await directEntry(actual))) {
    return { refusal: "This path follows a link or is inaccessible: " + absolute }
  }
  return { absolute }
}

/** One level only. The picker, completion, and explorer share filtering and ordering. */
export async function directoryEntries(
  folder: string,
  dataDir: string,
  options: { hidden: boolean; foldersOnly?: boolean; prefix?: string },
): Promise<WorkspaceEntry[]> {
  const prefix = options.prefix?.toLowerCase() ?? ""
  const entries = await readdir(folder, { withFileTypes: true })
  const result: WorkspaceEntry[] = []
  for (const entry of entries) {
    if (!options.hidden && entry.name.startsWith(".")) continue
    if (!entry.name.toLowerCase().startsWith(prefix)) continue
    if (!entry.isDirectory() && (options.foldersOnly || !entry.isFile())) continue
    if (isInternal(dataDir, resolve(folder, entry.name))) continue
    result.push({ path: entry.name, kind: entry.isDirectory() ? "dir" : "file" })
  }
  return result.sort((a, b) =>
    a.kind === b.kind ? a.path.localeCompare(b.path) : a.kind === "dir" ? -1 : 1,
  )
}

/** Shared editor and file-tool access check, including older loose watch entries. */
export async function watchedPath(
  rules: FileAccess,
  dataDir: string,
  path: string,
): Promise<WatchedPath> {
  const named = path.trim()
  const absolute = normalizeWatchPath(named)
  if (absolute === undefined) {
    return { refusal: `"${named}" is not a full path; give the path from /` }
  }
  if (isInternal(dataDir, absolute)) {
    const why = "the app's own data folder, which nothing here reads or saves"
    return { refusal: `\`${named}\` is inside ${why}.` }
  }
  const workspace = workspaceForPath(rules.workspaces ?? [], absolute)
  if (workspace) return workspacePath(workspace, absolute, dataDir)
  const enclosing = rules.enclosing(absolute)
  if (enclosing === undefined) {
    return { refusal: `\`${named}\` is not watched here, so nothing reads or saves it.` }
  }
  if (!isFolder(enclosing)) {
    return { refusal: "Folder missing or unavailable: " + enclosing + ". Check whether it moved." }
  }
  const contained = await containPath(enclosing, absolute)
  if (contained === undefined) {
    return { refusal: `\`${named}\` leaves \`${enclosing}\` through a link, so it is not opened.` }
  }
  return contained
}

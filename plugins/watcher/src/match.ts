import { statSync } from "node:fs"
import { isAbsolute, join, relative, sep } from "node:path"

import type { RoomWatch } from "@duck/contracts"

/**
 * Watch lists and `files.search` resolve against the project root (§7), and a
 * path is always named project-relative, `/`-separated, the way a change record
 * and the wire name it. A list is compiled once per version: the watcher asks
 * the same rules about every file-system event, so compiling per event would put
 * a glob construction on the hottest path in the plugin.
 */

const MAGIC = /[*?[\]{}!]/

/** One pattern, compiled, plus the folder it names when it names one. */
interface Rule {
  glob: Bun.Glob
  /** The folder whose whole subtree the pattern covers, project-relative. */
  folder?: string
  /** The glob source, so a scan walks exactly what a match tests. */
  source: string
}

/** A room's patterns, compiled once. */
export interface WatchRules {
  matches(path: string): boolean
  /** The glob sources, project-relative; one scan per source finds the files. */
  sources: string[]
}

/** The project-relative form of an absolute path, or nothing when it sits outside. */
export function toRelative(root: string, absolute: string): string | undefined {
  const path = relative(root, absolute)
  if (path === "" || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) return undefined
  return path.split(sep).join("/")
}

function compile(root: string, entry: string): Rule | undefined {
  const trimmed = entry.replace(/\/+$/, "")
  const absolute = isAbsolute(trimmed) ? trimmed : join(root, trimmed)
  const relativePath = toRelative(root, absolute)
  if (relativePath === undefined) return undefined
  if (MAGIC.test(relativePath)) {
    return { glob: new Bun.Glob(relativePath), source: relativePath }
  }
  let folder = false
  try {
    folder = statSync(absolute).isDirectory()
  } catch {
    // A path that is not on disk yet is still a path someone may be watching.
  }
  if (!folder) return { glob: new Bun.Glob(relativePath), source: relativePath }
  const source = `${relativePath}/**`
  return { glob: new Bun.Glob(source), folder: relativePath, source }
}

/** Compiles one watch list, or answers no to every path when it is empty. */
export function watchRules(root: string, paths: readonly string[]): WatchRules {
  const rules: Rule[] = []
  for (const entry of paths) {
    const compiled = compile(root, entry)
    if (compiled) rules.push(compiled)
  }
  return {
    matches(path) {
      for (const rule of rules) {
        if (rule.folder !== undefined) {
          if (path === rule.folder || path.startsWith(`${rule.folder}/`)) return true
        }
        if (rule.glob.match(path)) return true
      }
      return false
    },
    sources: rules.map((rule) => rule.source),
  }
}

/** Every room's rules, in room order; what a file-system event is tested against. */
export function roomRules(lists: readonly RoomWatch[], root: string): RoomWatchRules[] {
  return lists.map((list) => ({ roomId: list.roomId, rules: watchRules(root, list.watch.paths) }))
}

export interface RoomWatchRules {
  roomId: string
  rules: WatchRules
}

/** The rooms whose compiled watch list covers one path, in room order (§4 step 7). */
export function roomsMatching(rooms: readonly RoomWatchRules[], path: string): string[] {
  const matched: string[] = []
  for (const room of rooms) if (room.rules.matches(path)) matched.push(room.roomId)
  return matched
}

/** Every file the rules name, sorted, at most `limit`; the scan catch-up starts with. */
export async function scanFiles(
  root: string,
  rules: WatchRules,
  limit: number,
): Promise<string[]> {
  const found = new Set<string>()
  for (const source of rules.sources) {
    for await (const path of new Bun.Glob(source).scan({ cwd: root, onlyFiles: true, dot: false })) {
      found.add(path)
      if (found.size >= limit) return [...found].sort()
    }
  }
  return [...found].sort()
}

/** Whether a path names a file the watcher must never touch (§12). */
export function isInternal(path: string): boolean {
  return path === ".rubber-duck" || path.startsWith(".rubber-duck/")
}

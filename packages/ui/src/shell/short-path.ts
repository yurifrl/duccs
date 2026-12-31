import { libraryFileId } from "@duck/contracts"

/**
 * A path as the app shows it (§7): the core names the home folder in its
 * snapshot, and every list, chip and row reads a path below it as `~/…`. The
 * stored and sent value stays absolute; only what is painted is shortened, and
 * a path outside the home folder is shown exactly as it is.
 */
export function shortPath(path: string, home: string | undefined): string {
  if (libraryFileId(path)) return path.split("/").at(-1)!
  if (home === undefined) return path
  const base = home.endsWith("/") ? home.slice(0, -1) : home
  if (base.length === 0) return path
  if (path === base) return "~"
  if (path.startsWith(`${base}/`)) return `~/${path.slice(base.length + 1)}`
  return path
}

/**
 * Whether what the person typed names a place on this computer rather than a
 * fragment to search for: an absolute path or one starting with `~/` (§7). The
 * field adds such a path on Enter, which is the way in when no dialog exists.
 */
export function namesAPath(typed: string): boolean {
  const value = typed.trim()
  return value.startsWith("/") || value.startsWith("~/")
}

/** Keep the parent folder when a filename needs context in a compact label. */
export function tailOfPath(path: string): string {
  if (libraryFileId(path)) return shortPath(path, undefined)
  const parts = path.split("/").filter((part) => part.length > 0)
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`
}

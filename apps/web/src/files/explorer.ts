import { containsPath, watchedIn, type ChannelWorkspace, type WatchEntry, type WorkspaceDirectory } from "@duck/contracts"
import type { TreeRow } from "@duck/ui"

export type Directory = { page?: WorkspaceDirectory; error?: string }
export type FileAction =
  | { kind: "file"; path?: string }
  | { kind: "saveAs" | "folder" | "move" | "remove"; path: string }

/** A closed directory costs no listing. The Watching filter starts from explicit marks. */
export function explorerRows(
  folders: readonly ChannelWorkspace[],
  directories: ReadonlyMap<string, Directory>,
  toggled: ReadonlySet<string>,
  watching: boolean,
  entries: readonly WatchEntry[],
): TreeRow[] {
  const rows: TreeRow[] = []
  const watched = new Map(entries.filter((entry) => entry.workspaceId).map((entry) => [entry.path, entry]))
  function status(path: string, level: number, label: string) {
    rows.push({ key: "info:" + path, path, kind: "more", label, level, opens: false, open: false })
  }
  for (const folder of folders) {
    const marks = folder.watches
    const explicit = new Map(marks.map((mark) => [mark.path, mark]))
    if (watching && !marks.length) continue
    const visit = (path: string, label: string, level: number, dir: boolean) => {
      const on = watchedIn(folder, path)
      const match = watched.get(path)
      const missing = !!(watching && match?.missing)
      const excluded = explicit.get(path)?.enabled === false
      const nested = watching && dir
        ? marks.filter((mark) => mark.path !== path && containsPath(path, mark.path))
        : []
      // Show re-enabled children even inside an excluded or missing directory.
      const expanded = level === 1 || (watching && (!on || missing))
      const open = dir && (!missing || nested.length > 0) && expanded !== toggled.has(path)
      rows.push({
        key: path, path, label, level, opens: dir, open, missing, excluded,
        kind: dir ? (on ? "folder" : "path") : (on ? "file" : "content"),
        at: watching ? match?.files[0]?.at : undefined,
      })
      if (!open) return
      const page = directories.get(path)?.page
      const list = !watching || (on && !missing)
      const start = rows.length
      if (list && !page) status(path, level + 1, directories.get(path)?.error ?? "Loading…")
      const shown = new Set<string>()
      if (list && page) {
        for (const entry of page.entries) {
          const child = path + "/" + entry.path
          if (watching && !explicit.has(child) && !watchedIn(folder, child)) continue
          shown.add(child)
          visit(child, entry.path, level + 1, entry.kind === "dir")
        }
      }
      if (watching) {
        // Keep explicit marks reachable even inside excluded, hidden or missing directories.
        for (const mark of nested) {
          const label = mark.path.slice(path.length + 1)
          if (shown.has(path + "/" + label.split("/")[0])) continue
          if (nested.some((parent) => parent !== mark && containsPath(parent.path, mark.path))) continue
          visit(mark.path, label, level + 1, mark.kind === "dir")
        }
      }
      if (list && page && page.total > page.entries.length) status(path, level + 1, "")
      else if (rows.length === start) status(path, level + 1, watching ? "No watched files inside" : "Empty folder")
    }
    visit(folder.root, folder.name, 1, folder.kind === "dir")
  }
  return rows
}

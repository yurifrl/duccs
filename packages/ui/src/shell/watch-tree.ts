import type { WatchEntry, WatchEntryFile, WatchEntryKind } from "@duck/contracts"

import { shortPath } from "./short-path"

/**
 * What a row is (§6): a watched entry of one kind, a folder that is only on the way to one
 * (`path`), a file a watched folder or glob covers (`content`), or the count of the files not
 * drawn (`more`). It is what decides the row's icon and weight.
 */
export type TreeRowKind = WatchEntryKind | "path" | "content" | "more"

/**
 * One row the files tab draws (§6): the folder the entries share, a folder under it, a watched
 * entry, a file an entry covers, or the row that counts the files it does not draw.
 */
export type TreeRow = {
  kind: TreeRowKind
  /** Stable across a redraw, so focus and open state can name a row. */
  key: string
  /** The shared folder is 1; every level under it is one deeper (§6). */
  level: number
  /** What the row prints. */
  label: string
  /** The folder or entry the row stands for: what the tree keeps open by, and what a key acts on. */
  path: string
  /** Whether the row opens and closes. A leaf row keeps the arrow's slot empty (§6). */
  opens: boolean
  open: boolean
  /** The entry the row removes, when the row is the entry itself (§6). */
  remove?: WatchEntry
  missing?: boolean
  /** Explicit exception under a watched folder. */
  excluded?: boolean
  /** How many files the entry covers, for the count it prints on the right (§6). */
  count?: number
  /** When the room last recorded a change in this file, when it has (§4). */
  at?: number
  /** The files an entry covers, drawn under it while it is open (§6). */
  files?: readonly WatchEntryFile[]
  /** Files the entry covers beyond the ones drawn (§6). */
  more?: number
}

/** What one key does on the tree, given the row in focus (§6). */
export type KeyPlan = {
  /** The row focus moves to. */
  focus?: string
  /** The folder or entry whose open state the key flips. */
  toggle?: string
  /** The entry path the key stops watching. */
  remove?: string
}

/** One folder of the tree: what is watched in it, and the folders under it (§6). */
interface FolderNode {
  folder: string
  /** The entry that watches this folder itself, when one does: its remove control rides here (§6). */
  own?: WatchEntry
  entries: WatchEntry[]
  children: FolderNode[]
}

/** What a walk through the tree carries: the rows it has made, and the state it reads (§6). */
interface Walk {
  rows: TreeRow[]
  /** The folders and entries whose rows are shut, by path (§6). */
  closed: readonly string[]
  /** Every watched path, so an entry's contents never repeat an entry (§6). */
  watched: ReadonlySet<string>
}

const SEPARATOR = "/"

/** The segments of an absolute path, without the empty ones a leading slash leaves (§7). */
function segmentsOf(path: string): string[] {
  return path.split(SEPARATOR).filter((segment) => segment.length > 0)
}

/** The last segment of a path: what a file, a folder or a glob is called (§6). */
function tailOf(path: string): string {
  return segmentsOf(path).at(-1) ?? path
}

/** What a path names below a folder: the glob's own segments for a glob, the name otherwise. */
function below(path: string, folder: string): string {
  return path.startsWith(`${folder}${SEPARATOR}`) ? path.slice(folder.length + 1) : tailOf(path)
}

/**
 * The deepest folder every entry's own folder sits in, and no deeper (§6): what the tree's first
 * row prints, so no path prefix is printed twice.
 */
function sharedFolder(folders: readonly string[]): string {
  const [first = "", ...rest] = folders
  let common = segmentsOf(first)
  for (const folder of rest) {
    const parts = segmentsOf(folder)
    let at = 0
    while (at < common.length && at < parts.length && common[at] === parts[at]) at += 1
    common = common.slice(0, at)
  }
  return `${SEPARATOR}${common.join(SEPARATOR)}`
}

/**
 * Each entry under the folder it names (§6): a folder between the shared one and an entry is a
 * node of its own, holding nothing watched when nothing is, so it stays a label.
 */
function treeOf(entries: readonly WatchEntry[], root: string): FolderNode {
  const nodes = new Map<string, FolderNode>()
  const rootNode: FolderNode = { folder: root, entries: [], children: [] }
  nodes.set(root, rootNode)
  const depth = segmentsOf(root).length
  /** The node one folder sits on, with the folders above it made the first time it is asked for. */
  const nodeFor = (folder: string): FolderNode => {
    const parts = segmentsOf(folder)
    let parent = rootNode
    for (let at = depth; at < parts.length; at += 1) {
      const path = `${SEPARATOR}${parts.slice(0, at + 1).join(SEPARATOR)}`
      const held = nodes.get(path)
      const node = held ?? { folder: path, entries: [], children: [] }
      if (held === undefined) {
        nodes.set(path, node)
        parent.children.push(node)
      }
      parent = node
    }
    return parent
  }
  // Every folder is a node first, so an entry that watches a folder the tree already draws lands on
  // that folder's own row instead of beside it (§6).
  for (const entry of entries) nodeFor(entry.folder)
  for (const entry of entries) {
    const own = nodes.get(entry.path)
    if (own === undefined) nodeFor(entry.folder).entries.push(entry)
    else own.own = entry
  }
  return rootNode
}

/**
 * A label folder with one child and nothing watched in it reads as one row, `a/b/c` (§6): it says
 * the same thing in less space, and leaves the arrow for the folder that does hold something.
 */
function chainOf(node: FolderNode): { at: FolderNode; chain: string[] } {
  const chain: string[] = []
  let at = node
  for (;;) {
    chain.push(tailOf(at.folder))
    const held = at.own !== undefined || at.entries.length > 0
    if (held || at.children.length !== 1) return { at, chain }
    at = at.children[0] as FolderNode
  }
}

/** A folder row: the shared folder at the top, a label below it, or a watched folder's own row. */
function folderRow(node: FolderNode, level: number, walk: Walk, rootLabel?: string): void {
  const shown = rootLabel === undefined ? chainOf(node) : { at: node, chain: [] }
  const folder = shown.at.folder
  // A folder that is watched itself keeps its remove control on the row that folds it (§6).
  const own = shown.at.own
  // The shared folder heads the tree and never folds: shut, it would hide the whole list (§6).
  const top = rootLabel !== undefined
  const opens = !top && (shown.at.entries.length > 0 || shown.at.children.length > 0)
  const open = top || !walk.closed.includes(folder)
  walk.rows.push({
    kind: own === undefined ? "path" : "folder",
    key: `folder:${folder}`,
    level,
    label: rootLabel ?? `${shown.chain.join(SEPARATOR)}${SEPARATOR}`,
    path: folder,
    opens,
    open,
    ...(own === undefined ? {} : { remove: own, count: own.total }),
  })
  if (!open) return
  const folders = [...shown.at.children].sort((a, b) => a.folder.localeCompare(b.folder))
  for (const child of folders) folderRow(child, level + 1, walk)
  // Folders before files, as a file tree reads; each group by name (§6).
  const entries = [...shown.at.entries].sort(
    (a, b) =>
      Number(b.kind === "folder") - Number(a.kind === "folder") || a.path.localeCompare(b.path),
  )
  for (const entry of entries) entryRow(entry, level + 1, walk)
}

/** One entry row, with the files it covers under it while it is open (§6). */
function entryRow(entry: WatchEntry, level: number, walk: Walk): void {
  const files =
    entry.kind === "file" ? [] : entry.files.filter((file) => !walk.watched.has(file.path))
  const more = entry.kind === "file" ? 0 : entry.total - files.length
  const opens = files.length > 0 || more > 0
  const open = !walk.closed.includes(entry.path)
  const name = below(entry.path, entry.folder)
  walk.rows.push({
    kind: entry.kind,
    key: `entry:${entry.path}`,
    level,
    label: entry.kind === "folder" ? `${name}${SEPARATOR}` : name,
    path: entry.path,
    opens,
    open,
    remove: entry,
    missing: entry.kind === "file" && entry.total === 0,
    ...(entry.kind === "file"
      ? entry.files[0]?.at === undefined
        ? {}
        : { at: entry.files[0].at }
      : { count: entry.total }),
    ...(files.length === 0 ? {} : { files }),
    ...(more === 0 ? {} : { more }),
  })
  if (!opens || !open) return
  for (const file of files) {
    walk.rows.push({
      kind: "content",
      key: `file:${entry.path}:${file.path}`,
      level: level + 1,
      label: tailOf(file.path),
      path: file.path,
      opens: false,
      open: false,
      ...(file.at === undefined ? {} : { at: file.at }),
    })
  }
  if (more > 0) {
    walk.rows.push({
      kind: "more",
      key: `more:${entry.path}`,
      level: level + 1,
      label: `+ ${more} more`,
      path: entry.path,
      opens: false,
      open: false,
    })
  }
}

/**
 * The watch list as one tree (§6): the deepest folder the entries share is the top row, every
 * folder under it is a row of its own, and each entry hangs under the folder it sits in, a folder
 * or glob entry with the files it covers beneath it. Closed rows are named by path.
 */
export function watchRowsOf(
  entries: readonly WatchEntry[],
  closed: readonly string[],
  home: string | undefined,
): TreeRow[] {
  if (entries.length === 0) return []
  const root = sharedFolder(entries.map((entry) => entry.folder))
  const walk: Walk = {
    rows: [],
    closed,
    watched: new Set(entries.map((entry) => entry.path)),
  }
  folderRow(treeOf(entries, root), 1, walk, shortPath(root, home) || "./")
  return walk.rows
}

/** The row one level deeper that a row opens onto (§6). */
function childOf(rows: readonly TreeRow[], at: number, row: TreeRow): TreeRow | undefined {
  const next = rows[at + 1]
  return next !== undefined && next.level > row.level ? next : undefined
}

/** The row a level shallower that holds this one (§6). */
function parentOf(rows: readonly TreeRow[], at: number, row: TreeRow): TreeRow | undefined {
  for (let back = at - 1; back >= 0; back -= 1) {
    const held = rows[back]
    if (held !== undefined && held.level < row.level) return held
  }
  return undefined
}

/**
 * What a key does on the tree (§6): up and down move focus, right opens a row or steps into it,
 * left closes a row or steps out of it, and delete or backspace removes the entry in focus.
 */
export function keyPlanOf(
  rows: readonly TreeRow[],
  focused: string | undefined,
  key: string,
): KeyPlan {
  const at = rows.findIndex((row) => row.key === focused)
  const row = rows[at]
  if (row === undefined) return {}
  if (key === "ArrowDown") {
    const next = rows[at + 1]
    return next === undefined ? {} : { focus: next.key }
  }
  if (key === "ArrowUp") {
    const before = rows[at - 1]
    return before === undefined ? {} : { focus: before.key }
  }
  if (key === "ArrowRight") {
    if (!row.opens) return {}
    if (!row.open) return { toggle: row.path }
    const child = childOf(rows, at, row)
    return child === undefined ? {} : { focus: child.key }
  }
  if (key === "ArrowLeft") {
    if (row.opens && row.open) return { toggle: row.path }
    const parent = parentOf(rows, at, row)
    return parent === undefined ? {} : { focus: parent.key }
  }
  if (key === "Delete" || key === "Backspace") {
    return row.remove === undefined ? {} : { remove: row.remove.path }
  }
  return {}
}

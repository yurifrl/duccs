import {
  containsPath, watchForPath, workspaceGrant, workspacesIn, WorkspaceSchema,
  type ChannelWorkspace, type CommandReplies, type Room, type WatchEntry, type Workspace,
  type WorkspaceChange, type WorkspaceDirectory, type WorkspaceGrant, type WorkspaceKind,
} from "@duck/contracts"
import { safeText } from "./cells"
import { confirm, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

type FileRow = PanelRow & { watch?: PanelRow["select"]; mute?: PanelRow["select"] }
type Change = Exclude<WorkspaceChange, { kind: "forget" }>
const label = (text: string) => safeText(text).replaceAll("\n", " ")
const check = (active: boolean) => active ? "[x]" : "[ ]"

/** Editing a grant and confirming removal are local until the person explicitly commits. */
function workspaceManagement(change: (edit: Change) => Promise<void>) {
  let managing: string | undefined
  let grant: WorkspaceGrant | undefined
  let removing = false

  function close() {
    managing = undefined
    grant = undefined
    removing = false
  }

  function manage(rows: FileRow[], folder: ChannelWorkspace, members: CommandReplies["duck.list"]["ducks"]) {
    const { id, name, roomId } = folder
    const open = managing === id
    rows.push({ text: `  ${open ? "Done managing" : "Manage"} ${label(name)}`, tone: "link", select() {
      close()
      if (!open) managing = id
    } })
    if (!open) return
    rows.push({ text: "  Rename label in all chats", edit: {
      label: "Workspace label", value: label(name),
      submit: value => change({ kind: "rename", id, name: WorkspaceSchema.shape.name.parse(value) }),
    } })
    rows.push({ text: "  Duck access in this chat", tone: "author" })
    for (const duck of members) {
      const current = workspaceGrant(folder, duck.id)
      const draft = grant?.duckId === duck.id ? grant : undefined
      rows.push({ text: `  ${label(duck.name)} · ${current.access}${current.context ? " · context" : ""}${current.wake ? " · wake" : ""}`,
        tone: "link", select: () => { grant = draft ? undefined : { ...current } } })
      if (!draft) continue
      for (const access of ["none", "read", "write"] as const) {
        rows.push({ text: `    ${draft.access === access ? "(●)" : "( )"} ${access === "write" ? "read & write" : access}`,
          select: () => { draft.access = access } })
      }
      for (const [key, title] of [["context", "Include in context"], ["wake", "Wake on change"]] as const) {
        rows.push({ text: `    ${check(draft[key])} ${title}`, select: () => { draft[key] = !draft[key] } })
      }
      rows.push({ text: `    Save access for ${label(duck.name)}`, tone: "link",
        select: () => change({ kind: "grant", id, roomId, grant: { ...draft } }) })
      rows.push({ text: "    Cancel access changes", select: () => { grant = undefined } })
    }
    if (!members.length) rows.push({ text: "  No ducks in this chat", tone: "subtle" })
    rows.push({ text: removing ? "  Cancel removal" : "  Remove from chat…", select: () => { removing = !removing } })
    if (removing) {
      rows.push({ text: "  Stop watches and remove duck access here. Files stay on disk.", tone: "warning" })
      rows.push({ text: `  Confirm removal of ${label(name)}`, tone: "warning",
        select: () => change({ kind: "link", id, roomId, attached: false }) })
    }
  }

  return { close, manage }
}

/** Bound terminal layout work for large files and long, unbroken lines. */
export function previewRows(text: string, truncated = false): PanelRow[] {
  const excerpt = text.slice(0, 32768)
  const lines = safeText(excerpt).split("\n", 201)
  const rows = lines.slice(0, 200).map((line): PanelRow => ({ text: `  │ ${line}`, tone: "code" }))
  if (truncated || text.length > excerpt.length || lines.length > 200) {
    rows.push({ text: "  Preview truncated", tone: "warning" })
  }
  return rows
}

/** One channel's in-memory explorer. The host resolves paths and owns all permissions. */
export function filesPanel(client: Client, room: Room, library?: Pick<Panel, "load" | "paths">): Panel {
  const roomId = room.id
  let signal: AbortSignal
  let linked: ChannelWorkspace[] = []
  let saved: Workspace[] = []
  let members: CommandReplies["duck.list"]["ducks"] = []
  let watches: WatchEntry[] = []
  let watching = false
  let picking = false
  const management = workspaceManagement(change)
  let replacing: string | undefined
  let preview: { path: string; rows: PanelRow[] } | undefined
  let libraryUnavailable = false
  const directories = new Map<string, WorkspaceDirectory>()

  async function refresh(active: AbortSignal) {
    const [library, tree, roster] = await Promise.all([
      request(client, "workspace.list", { roomId }, active),
      request(client, "watch.get", { roomId }, active),
      request(client, "duck.list", {}, active),
    ])
    active.throwIfAborted()
    if (tree.roomId !== roomId) throw new Error("Wrong watch list")
    const next = workspacesIn(library.folders, roomId)
    if (linked.some(old => !next.some(f => f.id === old.id && f.root === old.root))) reset()
    linked = next
    saved = library.folders.filter(f => f.kind === "dir" && !f.channels.length &&
      !linked.some(folder => containsPath(folder.root, f.root) || containsPath(f.root, folder.root)))
    members = roster.ducks.filter(duck => room.duckIds.includes(duck.id))
    watches = tree.entries.filter(entry => !entry.workspaceId || (!entry.paused &&
      linked.some(folder => folder.id === entry.workspaceId && containsPath(folder.root, entry.path))))
  }

  function reset() {
    linked = []
    saved = []
    members = []
    watches = []
    directories.clear()
    preview = undefined
    watching = picking = false
    replacing = undefined
    management.close()
  }

  async function change(edit: Change) {
    const active = signal
    await request(client, "workspace.change", edit, active)
    if (edit.kind === "link") reset()
    if (edit.kind === "grant") management.close()
    replacing = undefined
    await refresh(active)
  }

  function add(kind: WorkspaceKind): FileRow {
    const title = kind === "dir" ? "workspace" : "file"
    return { text: `+ Add ${title}`, tone: "link", edit: {
      label: `Full ${title} path`, value: "", async submit(path) {
        const active = signal
        await request(client, "workspace.open", { roomId, path, kind }, active)
        reset()
        await refresh(active)
      },
    } }
  }

  async function browse(path: string, offset = 0) {
    const reply = await request(client, "workspace.browse", { roomId, path, offset }, signal)
    if (reply.path !== path || reply.entries.some(e => e.path === "." || e.path === ".." || e.path.includes("/"))) {
      throw new Error("Invalid directory")
    }
    const previous = directories.get(path)?.entries ?? []
    directories.set(path, { ...reply, entries: offset ? previous.concat(reply.entries) : reply.entries })
  }

  async function inspect(path: string) {
    if (preview?.path === path) { preview = undefined; return }
    const file = await request(client, "file.read", { roomId, path }, signal)
    if (file.path !== path) throw new Error("Wrong file")
    preview = { path, rows: previewRows(file.text, file.truncated) }
  }

  function entry(rows: FileRow[], folder: ChannelWorkspace | undefined, path: string, kind: WorkspaceKind, title: string, indent = "") {
    const directory = directories.get(path)
    const open = kind === "dir" ? !!directory : preview?.path === path
    const mark = folder && watchForPath(folder.watches, path)
    const set = (enabled: boolean, quiet?: boolean) => folder && change({ kind: "watch", roomId, id: folder.id, path, enabled, quiet })
    const status = folder ? check(!!mark?.enabled) : "[x]"
    rows.push({ text: `${indent}${status} ${open ? "▾" : "▸"} ${label(title)}${kind === "dir" ? "/" : ""}${mark?.quiet ? " · quiet" : ""}`,
      tone: open ? "author" : "link",
      select() {
        if (kind === "file") return inspect(path)
        if (!directory) return browse(path)
        directories.delete(path)
      },
      watch: folder ? () => {
        if (kind === "dir" && folder.watches.some(w => w.path !== path && containsPath(path, w.path))) {
          replacing = replacing === path ? undefined : path
          return
        }
        return set(!mark?.enabled)
      } : undefined,
      mute: kind === "file" && mark?.enabled ? () => set(true, !mark.quiet) : undefined,
    })
    if (replacing === path) {
      rows.push({ text: "  Replace existing watch rules inside this folder?", tone: "warning" })
      rows.push({ text: "  Cancel", select: () => { replacing = undefined } })
      rows.push({ text: mark?.enabled ? "  Stop watching all" : "  Watch all", tone: "warning", select: () => set(!mark?.enabled) })
    }
    if (kind === "file" && preview?.path === path) rows.push(...preview.rows)
    if (!directory || kind !== "dir") return
    const nested = indent + "  "
    for (const child of directory.entries) entry(rows, folder, `${path}/${child.path}`, child.kind, child.path, nested)
    if (!directory.entries.length) rows.push({ text: `${nested}Empty folder`, tone: "subtle" })
    else if (directory.total > directory.entries.length) {
      rows.push({ text: `${nested}Load more · ${directory.entries.length} of ${directory.total}`, tone: "link",
        select: () => browse(path, directory.entries.length) })
    }
  }

  async function removeLegacy(path: string) {
    // Replace only the legacy list. Preserve paused rules and changes made since this view opened.
    const active = signal
    const tree = await request(client, "watch.get", { roomId }, active)
    if (tree.roomId !== roomId) throw new Error("Wrong watch list")
    const current = tree.entries.filter(item => !item.workspaceId).map(item => item.path)
    if (current.includes(path)) {
      await request(client, "watch.set", { roomId, paths: current.filter(item => item !== path) }, active)
    }
    preview = undefined
    await refresh(active)
  }

  function watchedRows(rows: FileRow[]) {
    for (const item of watches) {
      const folder = linked.find(f => f.id === item.workspaceId)
      if (!folder) {
        const path = label(item.path)
        rows.push({ text: `Legacy watch · ${path}${item.paused ? " · paused" : ""}`, tone: "heading" })
        rows.push({ text: `  Remove legacy watch · ${path}`, tone: "link",
          edit: confirm("remove", path, () => removeLegacy(item.path), () => {}) })
        if (!item.paused) for (const file of item.files) entry(rows, undefined, file.path, "file", file.path)
        continue
      }
      if (item.excluded || item.missing) {
        rows.push({ text: `${item.missing ? "Missing" : "Excluded"} · ${label(item.path)} · clear override`, tone: "warning",
          select: () => change({ kind: "watch", id: folder.id, roomId, path: item.path, enabled: null }) })
      } else entry(rows, folder, item.path, item.kind === "folder" ? "dir" : "file", item.path)
    }
    if (!watches.length) rows.push({ text: "No watches. Use Space on a linked file or folder.", tone: "subtle" })
  }

  function rows(): FileRow[] {
    const result: FileRow[] = [{ text: watching ? "‹ All files" : `Watching · ${watches.length} ${watches.length === 1 ? "rule" : "rules"}`, tone: "link",
      select() {
        watching = !watching
        replacing = undefined
        preview = undefined
        management.close()
      } }]
    if (watching) watchedRows(result)
    else {
      result.push(add("dir"), add("file"))
      if (saved.length) {
        result.push({ text: `${picking ? "▾" : "▸"} Saved workspaces`, tone: "link", select: () => { picking = !picking } })
        if (picking) for (const item of saved) result.push({ text: `  + ${label(item.name)} · ${label(item.root)}`,
          select: () => change({ kind: "link", id: item.id, roomId, attached: true }) })
      }
      if (!linked.length) result.push({ text: "Add a workspace or a single file to this chat.", tone: "subtle" })
      for (const folder of linked) {
        entry(result, folder, folder.root, folder.kind, `${folder.name} · ${folder.root}`)
        management.manage(result, folder, members)
      }
    }
    return result
  }

  return {
    async load(active) {
      signal = active
      reset()
      const [, unavailable] = await Promise.all([
        refresh(active), library?.load(active).then(() => false, () => true),
      ])
      active.throwIfAborted()
      libraryUnavailable = !!unavailable
    },
    hints: () => libraryUnavailable ? "Library unavailable · r retry" : "Enter open  Space watch  m mute  r refresh",
    rows,
    key(key, index) {
      if (key === "space") return rows()[index]?.watch?.()
      if (key === "m") return rows()[index]?.mute?.()
    },
    paths() {
      const paths = new Set<string>(libraryUnavailable ? [] : library?.paths?.())
      for (const rule of watches) {
        if (rule.paused || rule.missing || rule.excluded) continue
        if (rule.workspaceId && rule.kind === "file") paths.add(rule.path)
        if (!rule.workspaceId) for (const file of rule.files) paths.add(file.path)
      }
      for (const folder of linked) if (folder.kind === "file") paths.add(folder.root)
      for (const { path, entries } of directories.values()) {
        for (const child of entries) if (child.kind === "file") paths.add(`${path}/${child.path}`)
      }
      return [...paths]
    },
  }
}

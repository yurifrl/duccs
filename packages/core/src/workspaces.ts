import { lstat, mkdir, realpath, rename, rmdir, stat, unlink } from "node:fs/promises"
import { basename, dirname, join, relative } from "node:path"
import {
  MAX_TOOL_LIST_ENTRIES,
  CommandError,
  type WorkspaceBinding,
  WORKSPACE_LIBRARY,
  documentBodySchema,
  containsPath,
  watchForPath,
  workspaceForPath,
  workspaceGrant,
  workspacesIn,
  type CommandPayloads,
  type Workspace,
  type WorkspaceChange,
  type WorkspaceChannel,
  type WorkspaceDirectory,
  type WorkspaceKind,
} from "@duck/contracts"
import {
  directoryEntries, isInternal, normalizeWatchPath, workspacePath,
} from "@duck/contracts/watch-paths"
import { CommandRefusedError } from "./client/commands"
import { identity } from "./files"
import type { RoomStore } from "./rooms/rooms"
import type { DocumentStore } from "./storage/documents"

export type WorkspaceStore = ReturnType<typeof openWorkspaces>

function absolutePath(value: string) {
  const path = value === "/" ? "/" : normalizeWatchPath(value)
  if (!path || path.includes("\0")) throw new CommandRefusedError("Choose a full folder or file path.")
  return path
}

/** Only one writer can change the library document at a time. Directory reads remain independent. */
export function openWorkspaces(documents: DocumentStore, rooms: RoomStore, dataDir: string) {
  const key = { kind: "workspaces" as const, id: WORKSPACE_LIBRARY }

  function foldersOf(document: { body: unknown } | undefined): Workspace[] {
    return document ? documentBodySchema(key.kind).parse(document.body).folders : []
  }

  async function list(): Promise<Workspace[]> {
    return foldersOf(await documents.read(key.kind, key.id))
  }

  function update<T>(edit: (folders: Workspace[]) => Promise<T>): Promise<T> {
    return documents.mutate([key], async ([current]) => {
      const folders = foldersOf(current)
      const result = await edit(folders)
      return { unit: { documents: [{ ...key, body: { folders } }] }, result }
    })
  }

  async function connected(roomId: string) {
    return workspacesIn(await list(), roomId)
  }

  async function forDuck(roomId: string, duckId: string) {
    const [room, linked] = await Promise.all([rooms.get(roomId), connected(roomId)])
    if (!room?.duckIds.includes(duckId)) return []
    return linked.filter((folder) => workspaceGrant(folder, duckId).access !== "none")
  }

  async function revoke(roomId: string, duckId: string) {
    if (!(await connected(roomId)).some((folder) => folder.grants.some((grant) => grant.duckId === duckId))) return
    await update(async (folders) => {
      for (const folder of folders) {
        const channel = folder.channels.find((item) => item.roomId === roomId)
        if (channel) channel.grants = channel.grants.filter((grant) => grant.duckId !== duckId)
      }
    })
  }

  async function resolveEntry(value: string, kind: WorkspaceKind) {
    const path = absolutePath(value)
    try {
      const root = await realpath(path)
      if (isInternal(dataDir, root)) throw new CommandRefusedError("The Duccs data folder is private.")
      const item = await stat(root)
      if (kind === "dir" ? !item.isDirectory() : !item.isFile()) {
        throw new CommandRefusedError(kind === "dir" ? "Choose a folder." : "Choose a regular file.")
      }
      return root
    } catch (error) {
      if (error instanceof CommandRefusedError) throw error
      throw new CommandRefusedError((kind === "dir" ? "Folder" : "File") + " missing or unavailable: " + path)
    }
  }

  async function checked(entry: Pick<Workspace, "kind" | "root">, path: string) {
    const result = await workspacePath(entry, path, dataDir)
    if ("refusal" in result) throw new CommandRefusedError(result.refusal)
    return result.absolute
  }

  async function bind(roomId: string, workspaceId: string, lifetime: AbortSignal): Promise<WorkspaceBinding> {
    const controller = new AbortController()
    const signal = AbortSignal.any([lifetime, controller.signal])
    const release = () => controller.abort()
    if (signal.aborted) throw new CommandError("unavailable", "Window disconnected.")
    const locate = (folders: Workspace[]) => workspacesIn(folders, roomId).find((item) => item.id === workspaceId)
    let entry: Workspace | undefined
    // Subscribe before looking up the link. An intervening unlink must not be
    // hidden by a second write restoring the same workspace to the same room.
    const unsubscribe = documents.subscribe((changes) => {
      for (const doc of changes) {
        if (doc.kind !== key.kind || doc.id !== key.id) continue
        const linked = locate(foldersOf(doc))
        if (!linked || (entry && (linked.root !== entry.root || linked.kind !== entry.kind))) release()
      }
    })
    signal.addEventListener("abort", unsubscribe, { once: true })
    const stale = () => new CommandError("stale", "The workspace link or item changed.")
    try {
      entry = (await list()).find((item) => item.id === workspaceId && item.channels.some((c) => c.roomId === roomId))
      if (!entry || signal.aborted) throw new CommandError("forbidden", "Workspace is not linked to this chat.")
      const { root, kind } = entry
      const checkRoot = async () => {
        if (signal.aborted || await resolveEntry(root, kind) !== root) throw stale()
        const current = await lstat(root, { bigint: true })
        if (signal.aborted || (kind === "file" ? !current.isFile() : !current.isDirectory())) throw stale()
        return identity(current)
      }
      const initial = await checkRoot()
      async function verify() {
        if (await checkRoot().catch(() => undefined) !== initial) {
          release()
          throw stale()
        }
      }
      return {
        signal, release, verify,
        async identify(path) {
          await verify()
          // The same canonical-path and internal-folder checks as a normal Files read.
          const base = kind === "file" ? dirname(root) : root
          const absolute = await checked({ root, kind }, join(base, path))
          if (relative(base, absolute) !== path) throw stale()
          const file = await lstat(absolute, { bigint: true })
          if (!file.isFile() || signal.aborted) throw stale()
          return { absolute, fileId: identity(file) }
        },
      }
    } catch (error) {
      release()
      throw error instanceof CommandError ? error : stale()
    }
  }

  async function link(folders: Workspace[], folder: Workspace, roomId: string) {
    if (folder.channels.some((channel) => channel.roomId === roomId)) return
    if (!(await rooms.get(roomId))) throw new CommandRefusedError("This channel no longer exists.")
    await checked(folder, folder.root)
    const overlap = workspacesIn(folders, roomId).find(({ root }) =>
      containsPath(root, folder.root) || containsPath(folder.root, root))
    if (overlap) throw new CommandRefusedError("This folder overlaps " + overlap.name + " in this channel.")
    folder.channels.push({ roomId, watches: [], grants: [] })
  }

  async function open({ path, roomId, kind = "dir" }: CommandPayloads["workspace.open"]) {
    const root = await resolveEntry(path, kind)
    if (root === "/") throw new CommandRefusedError("Choose a project folder below the filesystem root.")
    return update(async (folders) => {
      if (kind === "file" && roomId) {
        const attached = workspaceForPath(workspacesIn(folders, roomId), root)
        const existing = attached && folders.find((item) => item.id === attached.id)
        if (existing) return existing
      }
      let folder = folders.find((item) => item.root === root)
      if (folder && folder.kind !== kind) throw new CommandRefusedError("This entry changed type. Remove its old connection first.")
      if (!folder) {
        folder = { id: crypto.randomUUID(), name: basename(root).slice(0, 120), kind, root, channels: [] }
        folders.push(folder)
      }
      if (roomId) await link(folders, folder, roomId)
      return folder
    })
  }

  async function mark(
    folder: Workspace, channel: WorkspaceChannel, path: string, enabled: boolean | null, quiet = false,
  ) {
    const absolute = absolutePath(path)
    const [linked] = workspacesIn([folder], channel.roomId)
    if (!linked || !workspaceForPath([linked], absolute)) throw new CommandRefusedError("Choose an entry in this workspace.")
    if (enabled === null) {
      // Removing this one override is independent of both the disk and any child overrides.
      const name = relative(folder.root, absolute) || "."
      channel.watches = channel.watches.filter((watch) => watch.path !== name)
      return
    }
    const previous = linked.watches.find((watch) => watch.path === absolute)
    let kind = previous?.kind
    // An unavailable watch can still be removed. Only explicit, existing entries can expand coverage.
    if (enabled || !kind) {
      await checked(folder, absolute)
      const item = await lstat(absolute).catch(() => undefined)
      if (!item || (!item.isFile() && !item.isDirectory())) {
        throw new CommandRefusedError("Choose an existing file or folder.")
      }
      kind = item.isDirectory() ? "dir" : "file"
      if (folder.kind === "file" && kind !== "file") throw new CommandRefusedError("This file is no longer available.")
    }
    const next = linked.watches.filter((watch) => !containsPath(absolute, watch.path))
    const inherited = watchForPath(next, absolute)?.enabled ?? false
    if (quiet && kind !== "file") throw new CommandRefusedError("Choose a file to mute its change cards.")
    if (inherited !== enabled || (quiet && enabled)) {
      next.push({ path: absolute, kind, enabled, ...(quiet && enabled && { quiet: true }) })
    }
    channel.watches = next.map((watch) => ({ ...watch, path: relative(folder.root, watch.path) || "." }))
  }

  function change(edit: WorkspaceChange) {
    return update(async (folders) => {
      const folder = folders.find((item) => item.id === edit.id)
      if (!folder) throw new CommandRefusedError("Workspace no longer available.")
      switch (edit.kind) {
        case "rename":
          folder.name = edit.name
          return null
        case "forget":
          if (folder.channels.length) throw new CommandRefusedError("Disconnect this workspace from its channels first.")
          folders.splice(folders.indexOf(folder), 1)
          return null
        case "link":
          if (edit.attached) await link(folders, folder, edit.roomId)
          else {
            folder.channels = folder.channels.filter((c) => c.roomId !== edit.roomId)
            if (folder.kind === "file" && !folder.channels.length) folders.splice(folders.indexOf(folder), 1)
          }
          return null
      }
      const channel = folder.channels.find((item) => item.roomId === edit.roomId)
      if (!channel) throw new CommandRefusedError("Workspace disconnected from this channel.")
      switch (edit.kind) {
        case "watch":
          await mark(folder, channel, edit.path, edit.enabled, edit.quiet)
          break
        case "grant": {
          const { grant } = edit
          const room = await rooms.get(edit.roomId)
          if (!room?.duckIds.includes(grant.duckId)) throw new CommandRefusedError("Duck is not in the channel.")
          channel.grants = channel.grants.filter((item) => item.duckId !== grant.duckId)
          if (grant.access !== "none" || grant.context || grant.wake) channel.grants.push(grant)
          break
        }
      }
      return null
    })
  }

  /** The Add file picker also lists filenames. Reading bytes requires attachment. */
  async function browse(input: CommandPayloads["workspace.browse"]): Promise<WorkspaceDirectory> {
    const { roomId, offset = 0, hidden = false } = input
    let path = absolutePath(input.path)
    let root: string | undefined
    if (roomId) {
      const folder = workspaceForPath(await connected(roomId), path)
      if (!folder || folder.kind !== "dir") throw new CommandRefusedError("Folder outside this channel’s workspaces.")
      root = folder.root
      path = await checked(folder, path)
    } else {
      path = await resolveEntry(path, "dir")
    }
    const entries = await directoryEntries(path, dataDir, { hidden, foldersOnly: !roomId && input.picker !== "file" })
      .catch(() => { throw new CommandRefusedError("Cannot list folder: " + path) })
    return {
      path,
      parent: path === root || path === "/" ? undefined : dirname(path),
      entries: entries.slice(offset, offset + MAX_TOOL_LIST_ENTRIES),
      total: entries.length,
    }
  }

  /** A file operation never targets the root, its parent, or the app's own storage. */
  async function target(folders: Workspace[], roomId: string, path: string) {
    const absolute = absolutePath(path)
    const folder = workspaceForPath(workspacesIn(folders, roomId), absolute)
    if (!folder || absolute === folder.root || containsPath(absolute, dataDir) ||
        folders.some((other) => containsPath(absolute, other.root))) {
      throw new CommandRefusedError("Choose an entry inside this channel’s workspace.")
    }
    await checked(folder, absolute)
    return { folder, absolute }
  }

  async function createFolder({ roomId, path }: CommandPayloads["workspace.mkdir"]) {
    const { absolute } = await target(await list(), roomId, path)
    await mkdir(absolute)
    return null
  }

  async function remove({ roomId, path }: CommandPayloads["workspace.remove"]) {
    const { absolute } = await target(await list(), roomId, path)
    const entry = await lstat(absolute)
    if (entry.isDirectory()) await rmdir(absolute)
    else if (entry.isFile()) await unlink(absolute)
    else throw new CommandRefusedError("Select a file or empty folder.")
    return null
  }

  function move({ roomId, path, to }: CommandPayloads["workspace.move"]) {
    return update(async (folders) => {
      const [source, destination] = await Promise.all([
        target(folders, roomId, path), target(folders, roomId, to),
      ])
      if (source.folder.id !== destination.folder.id) throw new CommandRefusedError("Choose the same workspace.")
      const from = source.absolute
      const next = destination.absolute
      const exists = await lstat(next).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error
        return undefined
      })
      if (exists) throw new CommandRefusedError("An entry already exists at that path.")
      await rename(from, next)
      // A known move keeps only existing marks, including those in other channels.
      for (const folder of folders) {
        if (!containsPath(folder.root, from) || !containsPath(folder.root, next)) continue
        const before = relative(folder.root, from)
        const after = relative(folder.root, next)
        for (const channel of folder.channels) {
          channel.watches = channel.watches
            .filter((watch) => !containsPath(after, watch.path))
            .map((watch) => containsPath(before, watch.path)
              ? { ...watch, path: after + watch.path.slice(before.length) }
              : watch)
        }
      }
      return null
    })
  }

  async function unlinkRoom(roomId: string) {
    await update(async (folders) => {
      for (const folder of folders) folder.channels = folder.channels.filter((channel) => channel.roomId !== roomId)
    })
  }

  return { list, connected, bind, forDuck, revoke, unlinkRoom, open, change, browse, createFolder, move, remove }
}

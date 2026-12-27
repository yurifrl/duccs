import {
  type ChannelWorkspace,
  type CommandPayloads,
  type DocumentEnvelope,
  type Workspace,
  RoomWatchBodySchema,
  WorkspaceLibrarySchema,
  workspaceForPath,
  workspacesIn,
} from "@duck/contracts"
import { fileAccess, normalizeWatchPath, overlapsWorkspace } from "@duck/contracts/watch-paths"
import { openFileWriter, readWatchedFile } from "../files"
import { CommandRefusedError } from "../client/commands"
import type { Core } from "../core"
import type { FileLibrary } from "../file-library"
import type { WorkspaceStore } from "../workspaces"

type Ports = Pick<Core, "commands" | "paths" | "watch" | "documents" | "hooks"> & {
  workspaces: WorkspaceStore
  library: FileLibrary
}

export function registerWorkspace({ commands, paths, watch, documents, hooks, workspaces, library }: Ports): void {
  async function access(roomId: string) {
    const scope = await watch.scope(roomId)
    return fileAccess(scope.watch.paths, scope.workspaces ?? [])
  }

  function scoped(folder: Workspace, roomId?: string) {
    return roomId === undefined ? folder : { ...folder, channels: folder.channels.filter(c => c.roomId === roomId) }
  }
  commands.on("workspace.list", async ({ roomId }) => ({
    // Saved folders may be linked again. A loose file belongs only to its connected chats.
    folders: (await workspaces.list()).map(folder => scoped(folder, roomId))
      .filter(folder => roomId === undefined || folder.kind === "dir" || folder.channels.length),
  }))
  commands.on("workspace.open", async (input, client) => {
    const folder = await workspaces.open(input)
    return client.surface === "tui" ? scoped(folder, input.roomId) : folder
  })
  commands.on("workspace.change", workspaces.change)
  commands.on("workspace.browse", workspaces.browse)
  commands.on("workspace.mkdir", workspaces.createFolder)
  commands.on("workspace.move", workspaces.move)
  commands.on("workspace.remove", workspaces.remove)

  commands.on("files.complete", async (payload) => {
    const answered = await hooks.emit("files.complete", { prefix: payload.prefix })
    return { choices: answered.choices ?? [] }
  })

  commands.on("files.pick", async (payload) => {
    const picked = await hooks.emit("files.pick", { roomId: payload.roomId })
    // A dialog that could not open is not a cancel: the person sees why (§7).
    if (picked.error !== undefined) throw new CommandRefusedError(picked.error)
    return { paths: picked.paths ?? [] }
  })

  commands.on("watch.get", async (payload) => {
    return watch.tree(payload.roomId)
  })

  commands.on("watch.set", async (payload, client) => {
    if (client.surface === "tui") {
      // New legacy paths grant every duck context and wake access. The terminal
      // adds paths through workspace.change, where those grants are explicit.
      const { watch: current, paused = [] } = await watch.scope(payload.roomId)
      const existing = new Set([...current.paths, ...paused])
      if (payload.paths.some(path => !existing.has(path))) {
        throw new CommandRefusedError("Add files through the workspace instead.")
      }
    }
    await watch.setList({ roomId: payload.roomId, paths: [...payload.paths] })
    return null
  })

  commands.on("file.read", async (payload) => {
    return readWatchedFile(payload.path, await access(payload.roomId), paths.dataDir)
  })

  const writeWatchedFile = openFileWriter(paths.dataDir)
  commands.on("file.write", writeFile)
  commands.on("library.saveAs", (draft) => library.saveAs(draft, (text) =>
    writeFile({ roomId: draft.roomId, path: draft.path, text, expected: null }),
  ))

  async function writeFile({ roomId, path, text, expected }: CommandPayloads["file.write"]) {
    // Listen before the first asynchronous scope read. Its snapshot can
    // already be stale when it returns, even if a link was quickly restored.
    const pending: DocumentEnvelope[] = []
    let inspect: (doc: DocumentEnvelope) => void = (doc) => pending.push(doc)
    const unsubscribe = documents.subscribe((changes) => {
      for (const doc of changes) {
        if (doc.kind === "workspaces" || (doc.kind === "room-watch" && doc.id === roomId)) inspect(doc)
      }
    })
    try {
      const rules = await access(roomId)
      const absolute = normalizeWatchPath(path)
      const workspace = absolute && workspaceForPath(rules.workspaces, absolute)
      const entry = absolute && !workspace ? rules.entry(absolute) : undefined

      // Remember a disconnect even if the same workspace is reattached before
      // the write gets its turn. A different rule cannot take the original's place.
      function linked(folders: readonly ChannelWorkspace[]) {
        if (workspace) {
          return folders.some(({ id, root, kind }) =>
            id === workspace.id && root === workspace.root && kind === workspace.kind,
          )
        }
        return entry !== undefined && !overlapsWorkspace(entry, folders)
      }

      const grant = new AbortController()
      function revoke() {
        grant.abort(new CommandRefusedError("This file is no longer shared with the channel."))
      }

      inspect = (doc) => {
        if (doc.kind === "workspaces") {
          const { folders } = WorkspaceLibrarySchema.parse(doc.body)
          if (!linked(workspacesIn(folders, roomId))) revoke()
        } else if (entry && !RoomWatchBodySchema.parse(doc.body).watch.paths.includes(entry)) {
          revoke()
        }
      }
      pending.forEach(inspect)

      async function recheck() {
        const scope = await watch.scope(roomId)
        if (!linked(scope.workspaces ?? []) || (entry && !scope.watch.paths.includes(entry))) revoke()
        grant.signal.throwIfAborted()
        return grant.signal
      }

      return await writeWatchedFile(path, text, rules, expected, recheck)
    } finally {
      unsubscribe()
    }
  }
}

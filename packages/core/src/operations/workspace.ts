import {
  type ChannelWorkspace,
  type DocumentEnvelope,
  RoomWatchBodySchema,
  updatedPage,
  WorkspaceLibrarySchema,
  workspaceForPath,
  workspacesIn,
} from "@duck/contracts"
import { fileAccess, normalizeWatchPath, overlapsWorkspace } from "@duck/contracts/watch-paths"
import { openFileWriter, readWatchedFile } from "../files"
import { CommandRefusedError } from "../client/commands"
import type { Core } from "../core"
import type { WorkspaceStore } from "../workspaces"

type Ports = Pick<Core, "commands" | "paths" | "watch" | "documents" | "hooks"> & { workspaces: WorkspaceStore }

export function registerWorkspace({ commands, paths, watch, documents, hooks, workspaces }: Ports): void {
  async function access(roomId: string) {
    const scope = await watch.scope(roomId)
    return fileAccess(scope.watch.paths, scope.workspaces ?? [])
  }

  commands.on("workspace.list", async () => ({ folders: await workspaces.list() }))
  commands.on("workspace.open", workspaces.open)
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

  commands.on("page.update", (update) => {
    const key = { kind: "tab" as const, id: update.tabId }
    return documents.mutate([{ ...key, expectedVersion: update.expectedVersion }], ([document]) => {
      const body = updatedPage(document?.body, update)
      return { unit: { documents: [{ ...key, body }] }, result: null }
    })
  })

  commands.on("watch.set", async (payload) => {
    await watch.setList({ roomId: payload.roomId, paths: [...payload.paths] })
    return null
  })

  commands.on("file.read", async (payload) => {
    return readWatchedFile(payload.path, await access(payload.roomId), paths.dataDir)
  })

  const writeWatchedFile = openFileWriter(paths.dataDir)
  commands.on("file.write", async ({ roomId, path, text, expected }) => {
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
  })
}

import { updatedPage } from "@duck/contracts"
import { fileAccess } from "@duck/contracts/watch-paths"
import { readWatchedFile, writeWatchedFile } from "../files"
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

  commands.on("page.update", async (update) => {
    const document = await documents.read("tab", update.tabId)
    const body = updatedPage(document?.body, update)
    await documents.write([{ kind: "tab", id: body.id, body }])
    return null
  })

  commands.on("watch.set", async (payload) => {
    await watch.setList({ roomId: payload.roomId, paths: [...payload.paths] })
    return null
  })

  commands.on("file.read", async (payload) => {
    return readWatchedFile(payload.path, await access(payload.roomId), paths.dataDir)
  })

  commands.on("file.write", async (payload) => {
    return writeWatchedFile(
      payload.path,
      payload.text,
      await access(payload.roomId),
      paths.dataDir,
      payload.expected,
    )
  })
}

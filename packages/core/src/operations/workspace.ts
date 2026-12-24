import { updatedPage } from "@duck/contracts"
import { type WatchRules, watchRules } from "@duck/contracts/watch-paths"
import { readWatchedFile, writeWatchedFile } from "../files"
import { CommandRefusedError } from "../client/commands"
import type { Core } from "../core"

type Ports = Pick<Core, "commands" | "paths" | "watch" | "documents" | "hooks">

export function registerWorkspace({ commands, paths, watch, documents, hooks }: Ports): void {
  /** Every room's watch list as one rule set: what the editor may open and write (§7, §10). */
  async function watchedRules(): Promise<WatchRules> {
    const lists = await watch.lists()
    return watchRules(lists.flatMap((list) => list.watch.paths))
  }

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
    return readWatchedFile(payload.path, await watchedRules(), paths.dataDir)
  })

  commands.on("file.write", async (payload) => {
    return writeWatchedFile(
      payload.path,
      payload.text,
      await watchedRules(),
      paths.dataDir,
      payload.expected,
    )
  })
}

import {
  watchForPath, workspaceForPath, workspacesIn,
  type ReplyError, type Workspace, type WorkspaceChange, type WorkspaceKind,
} from "@duck/contracts"
import type { RequestFn } from "@duck/ui"
import { useState } from "react"

/** The channel owns its attachments. The library keeps folders available for reuse. */
export function useWorkspaces(
  folders: Workspace[],
  roomId: string | undefined,
  request: RequestFn,
  report: (error?: ReplyError) => void,
  openFile: (path: string) => Promise<string | undefined>,
) {
  const [picker, browse] = useState<WorkspaceKind>()
  const linked = roomId ? workspacesIn(folders, roomId) : []
  const marked = linked.flatMap((folder) => folder.watches.filter((watch) => watch.enabled).map((mark) => mark.path))
  const saved = folders.filter((folder) => folder.kind === "dir" && !linked.some(({ id }) => id === folder.id))
  function watching(path: string) {
    const item = workspaceForPath(linked, path)
    const mark = item && watchForPath(item.watches, path)
    return mark?.enabled ? mark : undefined
  }
  async function choose(path: string) {
    if (!roomId || !picker) return "Open a channel first."
    const reply = await request("workspace.open", { path, roomId, kind: picker })
    if (!reply.ok) return reply.error.message
    browse(undefined)
    report()
    if (picker === "file") await openFile(reply.payload.kind === "file" ? reply.payload.root : path)
  }

  async function change(edit: WorkspaceChange) {
    const reply = await request("workspace.change", edit)
    report(reply.ok ? undefined : reply.error)
    return reply.ok
  }

  return {
    linked, marked, watching, roomId, request, change, browse, saved,
    picker: picker && {
      request, kind: picker,
      saved: picker === "dir" ? saved : [],
      onCancel: () => browse(undefined),
      onChoose: choose,
    },
  }
}

export type Workspaces = ReturnType<typeof useWorkspaces>

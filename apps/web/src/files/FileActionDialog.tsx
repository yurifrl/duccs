import { workspaceForPath } from "@duck/contracts"
import { FileDialog } from "@duck/ui"
import { useState } from "react"
import type { FileAction } from "./explorer"
import type { Files } from "./use-files"
import type { Workspaces } from "./use-workspaces"

const titles = { file: "New file", folder: "New folder", move: "Rename or move", remove: "Delete from disk?" }

export function FileActionDialog({ spaces, files, action, close }: {
  spaces: Workspaces
  files: Files
  action: FileAction
  close: (changed?: boolean) => void
}) {
  const { linked, roomId, request } = spaces
  const { kind, path } = action
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const folders = linked.filter((item) => item.kind === "dir")
  const folder = workspaceForPath(folders, path)
  if (!folder || !roomId) return null
  const creating = kind === "file" || kind === "folder"
  const relative = path.slice(folder.root.length + 1)
  const blocked = !creating && files.hasDraft(path)

  async function submit(root: string, name: string, roomId: string) {
    if (busy || blocked) return
    if (kind !== "remove" && name.split("/").some((part) => !part || part === "." || part === "..")) {
      setError("Enter a path relative to this folder.")
      return
    }
    const to = root + "/" + name
    setBusy(true)
    let message: string | undefined
    try {
      if (kind === "file") {
        message = await files.open(to, true)
      } else {
        const reply = kind === "folder" ? await request("workspace.mkdir", { roomId, path: to })
          : kind === "move" ? await request("workspace.move", { roomId, path, to })
          : await request("workspace.remove", { roomId, path })
        if (!reply.ok) message = reply.error.message
        else if (!creating) files.moved(path, kind === "move" ? to : undefined)
      }
      if (message) setError(message)
      else close(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <FileDialog title={blocked ? "Unsaved changes" : titles[kind]} dismiss={() => { if (!busy) close() }}>
      <form className="file-operation" onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void submit(String(data.get("root") ?? folder.root), String(data.get("name") ?? "").trim(), roomId)
      }}>
        {blocked ? <p>Save or close all drafts under this path before continuing.</p>
          : kind === "remove" ? (
            <p>This permanently deletes <strong>{relative}</strong> from {folder.name}.
              Only files and empty folders can be deleted.</p>
          ) : (
            <>
              {creating && folders.length > 1 ? (
                <select name="root" aria-label="Workspace" defaultValue={folder.root}>
                  {folders.map(({ id, root, name }) => <option key={id} value={root}>{name}</option>)}
                </select>
              ) : <p>{folder.root}/</p>}
              <input name="name" autoFocus required aria-label="Relative path"
                defaultValue={creating && relative ? relative + "/" : relative}
                placeholder={kind === "folder" ? "Folder name" : "File name or relative path"}
                onFocus={(event) => {
                  const input = event.currentTarget
                  const end = input.value.length
                  input.setSelectionRange(creating ? end : input.value.lastIndexOf("/") + 1, end)
                }} />
            </>
          )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={() => close()}>Cancel</button>
          {!blocked && <button className={kind === "remove" ? "danger" : "primary"} disabled={busy}>
            {creating ? "Create" : kind === "move" ? "Move" : "Delete"}
          </button>}
        </footer>
      </form>
    </FileDialog>
  )
}

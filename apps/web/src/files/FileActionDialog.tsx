import { LibraryFileSchema, workspaceForPath } from "@duck/contracts"
import { FileDialog } from "@duck/ui"
import { useState } from "react"
import type { FileAction } from "./explorer"
import type { Files } from "./use-files"
import type { Workspaces } from "./use-workspaces"

const titles = {
  file: "New file", saveAs: "Save to disk", folder: "New folder",
  move: "Rename or move", remove: "Delete from disk?",
}
const verbs = { file: "Create", saveAs: "Save to disk", folder: "Create", move: "Move", remove: "Delete" }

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
  const draft = kind === "saveAs" ? files.tabs.find((file) => file.path === path) : undefined
  const from = draft?.suggestedFolder ?? path ?? ""
  const source = workspaceForPath(folders, from)
  const folder = source ?? (kind === "saveAs" ? folders[0] : undefined)
  if (!roomId || (kind === "saveAs" ? !draft : kind !== "file" && !folder)) return null
  const relative = source ? from.slice(source.root.length + 1) : ""
  const blocked = (kind === "move" || kind === "remove") && files.hasDraft(path)
  const newFile = kind === "file"
  const saveAs = kind === "saveAs"
  const choose = saveAs || kind === "folder"
  const prefix = choose && relative ? relative + "/" : ""
  const initial = newFile ? "" : choose ? prefix + (draft?.path.split("/").at(-1) ?? "") : relative

  async function submit(root: string, name: string, roomId: string) {
    if (busy || blocked) return
    if (newFile && !LibraryFileSchema.shape.name.safeParse(name).success) {
      setError("Use a file name without a directory or special characters such as /, \\ or :.")
      return
    }
    if (kind !== "remove" && name.split("/").some((part) => !part || part === "." || part === "..")) {
      setError("Enter a path relative to this folder.")
      return
    }
    const to = root + "/" + name
    setBusy(true)
    let message: string | undefined
    try {
      if (kind === "file") message = await files.library.create(name, path)
      else if (kind === "saveAs") message = await files.library.saveAs(path, to)
      else {
        const reply = kind === "folder" ? await request("workspace.mkdir", { roomId, path: to })
          : kind === "move" ? await request("workspace.move", { roomId, path, to })
          : await request("workspace.remove", { roomId, path })
        if (!reply.ok) message = reply.error.message
        else if (kind !== "folder") files.moved(path, kind === "move" ? to : undefined)
      }
      if (message) setError(message)
      else close(!newFile)
    } finally {
      setBusy(false)
    }
  }

  return (
    <FileDialog title={blocked ? "Unsaved changes" : titles[kind]} dismiss={() => { if (!busy) close() }}>
      <form className="file-operation" onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void submit(String(data.get("root") ?? folder?.root ?? ""), String(data.get("name") ?? "").trim(), roomId)
      }}>
        {blocked ? <p>Save or close all drafts under this path before continuing.</p>
          : kind === "remove" ? (
            <p>This permanently deletes <strong>{relative}</strong> from {folder?.name}.
              Only files and empty folders can be deleted.</p>
          ) : (
            <>
              {newFile && <p>{files.library.local
                ? "Your draft autosaves in the library until you choose a location on disk."
                : "Your file autosaves in the library. Mention it in chat to share it."}</p>}
              {saveAs && <p>{folder
                ? "Move the draft from the library to a new file. Existing files stay untouched."
                : "Choose a workspace folder to save this draft on disk."}</p>}
              {!newFile && folder && (choose && folders.length > 1 ? (
                <select name="root" aria-label="Workspace" defaultValue={folder.root}>
                  {folders.map(({ id, root, name }) => <option key={id} value={root}>{name} · {root}</option>)}
                </select>
              ) : <p>{folder.root}/</p>)}
              {(newFile || folder) && <input name="name" autoFocus required aria-label={newFile ? "File name" : "Relative path"}
                defaultValue={initial} autoComplete="off"
                placeholder={newFile ? "File name, e.g. main.c" : kind === "folder" ? "Folder name" : "File name or relative path"}
                onFocus={(event) => {
                  const input = event.currentTarget
                  const end = input.value.length
                  input.setSelectionRange(kind === "folder" ? end : input.value.lastIndexOf("/") + 1, end)
                }} />}
            </>
          )}
        {error && <p role="alert">{error}</p>}
        <footer>
          {saveAs && <button type="button" disabled={busy} onClick={() => spaces.browse("dir")}>Add workspace</button>}
          <button type="button" disabled={busy} onClick={() => close()}>Cancel</button>
          {!blocked && (newFile || folder) &&
            <button className={kind === "remove" ? "danger" : "primary"} disabled={busy}>{verbs[kind]}</button>}
        </footer>
      </form>
    </FileDialog>
  )
}

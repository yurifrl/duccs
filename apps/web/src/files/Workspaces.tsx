import { useState } from "react"
import { workspaceGrant, type ChannelWorkspace, type DuckSpec, type WorkspaceGrant } from "@duck/contracts"
import { FileDialog } from "@duck/ui"
import type { Files } from "./use-files"
import type { Workspaces } from "./use-workspaces"

function DuckAccess({ folder, duck, change }: {
  folder: ChannelWorkspace
  duck: DuckSpec
  change: Workspaces["change"]
}) {
  const grant = workspaceGrant(folder, duck.id)
  const save = (edit: Partial<WorkspaceGrant>) => void change({
    kind: "grant", id: folder.id, roomId: folder.roomId, grant: { ...grant, ...edit },
  })
  const canWrite = duck.capabilities.some((cap) => cap.id === "workspace")
  const canRead = canWrite || duck.capabilities.some((cap) => cap.id === "files.read")
  return (
    <div className="workspace-grant" role="group" aria-label={duck.name}>
      <strong>{duck.name}</strong>
      <select aria-label={duck.name + " file access"} value={grant.access}
        onChange={(e) => save({ access: e.target.value as WorkspaceGrant["access"] })}>
        <option value="none">No access</option>
        <option value="read">Read</option>
        <option value="write">Read &amp; write</option>
      </select>
      <label>
        <input type="checkbox" checked={grant.context} onChange={(e) => save({ context: e.target.checked })} />
        Include in context
      </label>
      <label>
        <input type="checkbox" checked={grant.wake} onChange={(e) => save({ wake: e.target.checked })} />
        Wake on change
      </label>
      {grant.access === "write" && !canWrite
        ? <small>Enable the workspace capability on this duck to write files.</small>
        : grant.access === "read" && !canRead &&
          <small>Enable files.read or workspace on this duck to read files.</small>}
    </div>
  )
}

export type WorkspaceAction = { kind: "remove" | "access" | "rename"; id: string }

/** These less frequent actions belong to a single item in the open chat's file tree. */
export function WorkspaceDialog({ spaces, files, action, ducks, close }: {
  spaces: Workspaces
  files: Files
  action: WorkspaceAction
  ducks: DuckSpec[]
  close: () => void
}) {
  const [busy, setBusy] = useState(false)
  const item = spaces.linked.find(({ id }) => action.id === id)
  if (!item) return null
  const { root, name, id, roomId } = item
  const blocked = files.hasDraft(root, roomId)
  const titles = { access: "Duck access", rename: "Rename workspace", remove: "Remove from chat?" }

  return (
    <FileDialog title={titles[action.kind]} dismiss={close}>
      <p>{root}</p>
      {action.kind === "access" && (
        <div className="workspace-access">
          {ducks.length ? (
            <>
              <p>File access covers {item.kind === "dir" ? "this folder" : "this file"} in this chat.
                Context shares watched contents. Wake starts a turn on a watched change.</p>
              {ducks.map((duck) => <DuckAccess key={duck.id} folder={item} duck={duck} change={spaces.change} />)}
            </>
          ) : <p>Add a duck to this chat to share access.</p>}
          <footer><button onClick={close}>Done</button></footer>
        </div>
      )}
      {action.kind === "rename" && (
        <form className="file-operation" onSubmit={async (event) => {
          event.preventDefault()
          const value = String(new FormData(event.currentTarget).get("name")).trim()
          if (!value) return
          setBusy(true)
          await spaces.change({ kind: "rename", id, name: value })
          close()
        }}>
          <input name="name" autoFocus required maxLength={120} aria-label="Workspace name" defaultValue={name} />
          <p>The saved name changes everywhere you use this workspace. The folder stays on disk.</p>
          <footer>
            <button type="button" onClick={close}>Cancel</button>
            <button disabled={busy} className="primary">Rename</button>
          </footer>
        </form>
      )}
      {action.kind === "remove" && (
        <>
          <p>{blocked ? "Save or close your drafts here before removing this item."
            : "This stops its watches and removes duck access in this chat. Files stay on disk."}</p>
          <footer>
            <button onClick={close}>Cancel</button>
            {!blocked && <button className="danger" disabled={busy} onClick={async () => {
              setBusy(true)
              if (await spaces.change({ kind: "link", id, roomId, attached: false })) {
                files.moved(root, undefined, roomId)
              }
              close()
            }}>Remove from chat</button>}
          </footer>
        </>
      )}
    </FileDialog>
  )
}

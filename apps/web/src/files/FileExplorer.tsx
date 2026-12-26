import { useState } from "react"
import { workspaceForPath, type DuckSpec, type WatchEntry } from "@duck/contracts"
import { FileDialog, FileRows, FilesTree, type TreeRow } from "@duck/ui"
import type { FileAction } from "./explorer"
import { useDirectories } from "./use-directories"
import type { Files } from "./use-files"
import type { Workspaces } from "./use-workspaces"
import { WorkspaceDialog, type WorkspaceAction } from "./Workspaces"

export type ExplorerProps = {
  spaces: Workspaces
  files: Files
  entries: WatchEntry[]
  home?: string
  ducks: DuckSpec[]
  onRemove: (path: string) => void
  refresh: () => void
  revision: string
  selectProject?: (workspaceId: string) => void
}

type Menu = { row: TreeRow; x: number; y: number }

function clearLabel(row: TreeRow) {
  if (row.excluded) return "Clear exclusion"
  if (row.missing) return "Remove watch"
}

function mark(spaces: Workspaces, path: string, enabled: boolean | null, quiet = false) {
  const folder = workspaceForPath(spaces.linked, path)
  if (folder) void spaces.change({
    kind: "watch", roomId: folder.roomId, id: folder.id, path, enabled, quiet,
  })
}

export function WatchButton({ spaces, path, clear }: { spaces: Workspaces; path: string; clear?: string }) {
  const active = spaces.watching(path)
  const on = !!active
  const label = (clear ?? (on ? "Stop watching" : "Watch")) + " " + path.split("/").at(-1)
  return (
    <button type="button" className="watch-file" aria-label={label} aria-pressed={on}
      title={active?.quiet ? "Watching quietly · " + label : label}
      aria-description={active?.quiet ? "Change cards are muted" : undefined}
      onClick={(event) => { event.stopPropagation(); mark(spaces, path, clear ? null : !on) }}
      onKeyDown={(event) => event.stopPropagation()}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor"
        strokeWidth="1.55" aria-hidden="true">
        <path d="M1.5 10Q5 3.5 10 3.5T18.5 10Q15 16.5 10 16.5T1.5 10Z" />
        <circle cx="10" cy="10" r="2.8" fill={on ? "currentColor" : "none"} />
      </svg>
    </button>
  )
}

export function Explorer({ spaces, files, entries, home, ducks, onRemove, refresh, revision, act, selectProject }:
  ExplorerProps & { act: (action: FileAction) => void }) {
  const [watching, setWatching] = useState(false)
  const [menu, setMenu] = useState<Menu>()
  const [manage, setManage] = useState<WorkspaceAction>()
  const { roomId, linked, marked } = spaces
  const legacy = entries.filter((entry) => !entry.workspaceId)
  const tree = useDirectories(spaces, watching, entries, revision)
  const selected = files.current?.path
  const open = (path: string) => void files.open(path)
  const target = menu && workspaceForPath(linked, menu.row.path)
  const active = menu && spaces.watching(menu.row.path)
  const clear = menu && clearLabel(menu.row)

  function actions(row: TreeRow) {
    if (row.kind === "more") return row.label ? null : (
      <button onClick={() => tree.more(row.path)}>Load more</button>
    )
    return (
      <div className="entry-actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <WatchButton spaces={spaces} path={row.path} clear={clearLabel(row)} />
        <button className="entry-menu" title={row.path} aria-label={"Actions for " + row.label} aria-haspopup="dialog"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            setMenu({ row, x: rect.left, y: rect.bottom })
          }}>•••</button>
      </div>
    )
  }

  return (
    <>
      {linked.length > 0 ? (
        <>
          <div className="file-filters">
            <button aria-pressed={!watching} onClick={() => setWatching(false)}>All files</button>
            <button aria-pressed={watching} onClick={() => setWatching(true)}>
              Watching <span>{marked.length}</span>
            </button>
            <button aria-label="Refresh files" title="Refresh files" onClick={refresh}>
              <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor"
                strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" aria-hidden="true">
                <path d="M15 7a6.3 6.3 0 1 0 .1 4M15 2.5V7h-4.5" />
              </svg>
            </button>
          </div>
          {watching && !tree.rows.length ? (
            <p className="file-tip">Right-click a file or folder and choose Enable watch.</p>
          ) : (
            <FileRows rows={tree.rows} label={watching ? "Watching" : "Workspace files"}
              fold={tree.fold} selected={selected} onOpen={open} actions={actions}
              onMenu={(row, x, y) => setMenu({ row, x, y })} />
          )}
          {!watching && <label className="hidden-files">
            <input type="checkbox" checked={tree.hidden} onChange={tree.toggleHidden} /> Show hidden files
          </label>}
        </>
      ) : (
        <div className="file-intro">
          <strong>Add a workspace or a single file</strong>
          <p>You can add several folders here. Right-click a file or folder to enable watch.</p>
          {spaces.saved.map((folder) => (
            <button key={folder.id} title={folder.root} onClick={() => roomId &&
              void spaces.change({ kind: "link", id: folder.id, roomId, attached: true })}>
              Add {folder.name}
            </button>
          ))}
        </div>
      )}
      {legacy.length > 0 && (
        <details className="previous-watches" open={linked.length === 0 || watching}>
          <summary>Previous watches · {legacy.length}</summary>
          <FilesTree entries={legacy} selected={selected} onOpen={open} home={home} onRemove={onRemove} />
        </details>
      )}
      {manage && <WorkspaceDialog action={manage} spaces={spaces} files={files}
        ducks={ducks} close={() => setManage(undefined)} />}
      {menu && target && (
        <FileDialog title={menu.row.label} dismiss={() => setMenu(undefined)} at={menu}>
          <div onClick={() => setMenu(undefined)}>
            <strong title={menu.row.path}>{menu.row.label}</strong>
            {!menu.row.opens && !menu.row.missing && <button onClick={() => open(menu.row.path)}>Open</button>}
            <button onClick={() => mark(spaces, menu.row.path, clear ? null : !active)}>
              {clear ?? (active ? "Stop watching" : "Enable watch")}
            </button>
            {active && !menu.row.opens && !menu.row.missing && (
              <button onClick={() => mark(spaces, menu.row.path, true, !active.quiet)}>
                {active.quiet ? "Show changes in chat" : "Mute change cards"}
              </button>
            )}
            {menu.row.opens && !menu.row.missing && (
              <>
                <button onClick={() => act({ kind: "file", path: menu.row.path })}>New file</button>
                <button onClick={() => act({ kind: "folder", path: menu.row.path })}>New folder</button>
              </>
            )}
            {menu.row.path === target.root ? (
              <>
                {selectProject && <button onClick={() => selectProject(target.id)}>Use as project</button>}
                <button onClick={() => setManage({ kind: "access", id: target.id })}>Duck access</button>
                {target.kind === "dir" && (
                  <button onClick={() => setManage({ kind: "rename", id: target.id })}>Rename workspace</button>
                )}
                <button onClick={() => setManage({ kind: "remove", id: target.id })}>Remove from chat</button>
              </>
            ) : !menu.row.missing && (
              <>
                <button onClick={() => act({ kind: "move", path: menu.row.path })}>Rename or move</button>
                <button className="danger" onClick={() => act({ kind: "remove", path: menu.row.path })}>
                  Delete from disk
                </button>
              </>
            )}
          </div>
        </FileDialog>
      )}
    </>
  )
}

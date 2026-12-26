import { useSyncExternalStore, type ReactNode } from "react"
import { type PanelView } from "@duck/contracts"
import { profiles } from "./profiles"
import type { CodingSession } from "./session"

export type CodingPanel = PanelView<CodingSession>

export function useCoding(session: CodingSession) {
  useSyncExternalStore(session.subscribe, session.snapshot)
  return session
}

export function Panel({ session, children }: { session: CodingSession; children: ReactNode }) {
  const { project, error, pending, view } = session
  const folders = view.editor.workspaces()
  return (
    <section className="coding-panel">
      {pending && <p role="status">{pending}</p>}
      {error && <p className="issue" role="alert">{error}
        <button aria-label="Dismiss coding notice" onClick={() => { session.error = undefined; session.changed() }}>×</button>
      </p>}
      {project?.runs.error && <p className="issue" role="alert">{project.runs.error}</p>}
      {project || session.draft || session.preview ? children : !pending && (
        <div className="coding-start">
          <strong>{folders.length ? "Choose a project" : "Open a workspace in Files"}</strong>
          <span>Choose the files to use in this window. No watch is required.</span>
          <div className="coding-row">{folders.map((folder) => (
            <button key={folder.id} title={folder.root} onClick={() => session.selectProject(folder.id)}>
              {folder.name}
            </button>
          ))}</div>
        </div>
      )}
    </section>
  )
}

export function JobStatus({ session }: { session: CodingSession }) {
  const project = session.project
  if (!project) return null
  const { runs, selection } = project
  return (
    <div className="coding-row">
      <strong className={runs.error ? "issue" : "status"}>{runs.status}</strong>
      <code>{selection.entry}</code>
      <small>{profiles[selection.language].triple ?? selection.target}</small>
      {runs.output && <small title={runs.output.build.id}>Build {runs.output.build.id.slice(0, 8)}</small>}
      {runs.output && !session.outputCurrent && <small className="issue">Earlier input</small>}
      {runs.task && <button onClick={() => runs.cancel()}>Cancel</button>}
    </div>
  )
}

import { useSyncExternalStore, type ReactNode } from "react"
import { isLibraryWorkspaceId, type PanelView } from "@duck/contracts"
import { targetOf } from "./profiles"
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
          <strong>{folders.length ? "Choose a project" : "Create a file or link one from the library"}</strong>
          <span>{folders.length ? "Choose the files to use with browser tools in this window."
            : "Open Files to get started with browser tools."}</span>
          <div className="coding-row">{folders.map((folder) => (
            <button key={folder.id} title={isLibraryWorkspaceId(folder.id) ? folder.name : folder.root} onClick={() => session.selectProject(folder.id)}>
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
      <small>{targetOf(selection.language, selection.target)}</small>
      {runs.output && <small title={runs.output.build.id}>Build {runs.output.build.id.slice(0, 8)}</small>}
      {runs.output && !session.outputCurrent && <small className="issue">Earlier input</small>}
      {runs.task && <button onClick={() => runs.cancel()}>Cancel</button>}
    </div>
  )
}

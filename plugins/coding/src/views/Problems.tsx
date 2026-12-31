import type { CodingDiagnostic } from "@duck/contracts"
import { Markdown } from "@duck/ui"

import { codingCommands } from "../commands"
import type { CapturedProject } from "../browser/project"
import { type CodingPanel, JobStatus, Panel, useCoding } from "../components"
import { profiles } from "../profiles"
import type { CodingSession } from "../session"
import { ProjectPicker, SharePreview, Suggestions } from "./Workspace"

function Issues({ session, input, issues }: {
  session: CodingSession
  input: CapturedProject
  issues: readonly CodingDiagnostic[]
}) {
  return (
    <div className="coding-list">
      {issues.map(({ severity, location, message, code }, index) => (
        <button key={index} disabled={!location} onClick={() => location &&
          void session.reveal(input, location).catch((reason) => session.report(reason))}>
          <strong className={severity === "error" ? "issue" : "hint"}>{code ?? severity}</strong>
          {location && <code>{location.path}:{location.start.line + 1}:{location.start.character + 1}</code>}
          {message}
        </button>
      ))}
    </div>
  )
}

export function Problems({ controller }: CodingPanel) {
  const session = useCoding(controller)
  const { project, draft, preview, live, result, view } = session
  const { check } = codingCommands(session)
  return (
    <Panel session={session}>
      {project?.pins && preview ? <SharePreview key={[preview.anchor.fileId, preview.anchor.inputId, preview.anchor.from, preview.anchor.to, preview.intent].join(":")} session={session} preview={preview} />
        : draft ? <ProjectPicker key={draft.workspaceId} session={session} initial={draft} />
        : project && <>
          <div className="coding-row">
            <strong className={live?.issues.length ? "hint" : "status"}>{live
              ? live.issues.length ? live.issues.length + " problems" : "No compiler errors"
              : session.checking ? "Checking project…" : "Check unavailable"}</strong>
            <small>{profiles[project.selection.language].languageService ?? "Compiler"} · {project.selection.entry}</small>
            {live && <code title={live.input.id}>Input {live.input.id.slice(0, 8)}</code>}
            <button disabled={!!check.disabled} title={check.shortcut} onClick={check.run}>Check</button>
            <button onClick={() => session.selectProject(project.selection.workspaceId)}>Project files</button>
          </div>
          {result && <>
            <div className="coding-row">
              <h4>{result.title}</h4>
              <button onClick={() => { session.result = undefined; session.changed() }}>Dismiss</button>
            </div>
            {result.detail && <Markdown text={result.detail} />}
            {result.locations?.length === 0 && <p>No matches in this project.</p>}
            {result.locations?.map((location, index) => (
              <button key={index} onClick={() => void session.reveal(result.input, location).catch((e) => session.report(e))}>
                {location.path}:{location.start.line + 1}:{location.start.character + 1}
              </button>
            ))}
          </>}
          {live && <Issues session={session} input={live.input} issues={live.issues} />}
          {project.pins && view.reviews.length > 0 && <>
            <h4>Review threads</h4>
            {view.reviews.map((root) => (
              <div className="coding-row" key={root.rootId}>
                <button onClick={() => view.openThread(root.rootId)}>{root.anchor.path} · {root.anchor.from}–{root.anchor.to}</button>
                <small>{root.resolved ? "Resolved" : "Open"}</small>
                <button onClick={() => void session.revealReview(root).catch((e) => session.report(e))}>Reveal</button>
              </div>
            ))}
          </>}
          {project.pins && <Suggestions session={session} />}
          <p>Project files · {project.selection.paths.join(", ")}</p>
        </>}
    </Panel>
  )
}

export function Output({ controller }: CodingPanel) {
  const session = useCoding(controller)
  const runs = session.project?.runs
  const output = runs?.output
  const run = output?.result.run
  return (
    <Panel session={session}>
      <JobStatus session={session} />
      {runs && <div className="coding-row">
        <button disabled={!!runs.task || !!runs.paused} onClick={() => session.start("Build")}>Build</button>
        <button disabled={!!runs.task || !!runs.paused} onClick={() => session.start("Run")}>Run</button>
        {output && <code>Input {output.input.id.slice(0, 8)}</code>}
      </div>}
      {output && <>
        <Issues session={session} input={output.input} issues={output.result.diagnostics} />
        {output.build.stderr && <pre>{output.build.stderr}</pre>}
        {output.build.stdout && <pre>{output.build.stdout}</pre>}
      </>}
      {run && <>
        <div className="coding-row">
          <h4>Run {run.id.slice(0, 8)}</h4>
          <strong>{run.exitCode === null ? "No exit status" : "Exit code " + run.exitCode}</strong>
          {runs?.completed && <button onClick={() => session.open("memory")}>Inspect memory</button>}
        </div>
        {run.trap?.length ? <p>{run.trap.map((frame) =>
          frame.path ? frame.name + " · " + frame.path + ":" + frame.line : frame.name).join(" ← ")}</p> : null}
        <pre aria-label="Standard output">{run.stdout || "(no standard output)"}</pre>
        {run.stderr && <pre className="issue" aria-label="Standard error">{run.stderr}</pre>}
      </>}
    </Panel>
  )
}

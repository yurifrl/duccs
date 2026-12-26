import { useState } from "react"

import { useCoding } from "./components"
import { profiles } from "./profiles"
import type { CodingSession } from "./session"

export function Toolbar({ session }: { session: CodingSession }) {
  const { project, view } = useCoding(session)
  const [more, show] = useState(false)
  const ready = !!session.currentFile()
  const busy = !!project?.runs.task || !!project?.runs.paused
  const supported = project && profiles[project.selection.language].languageService
  function pick() {
    const folder = view.editor.selection()?.workspaceId
    if (folder) session.selectProject(folder)
    else session.open("problems")
  }
  return (
    <div className="coding-controls">
      <button type="button" title="Attach files for coding tools" onClick={pick}>{project ? "Project" : "Use as project"}</button>
      {project && <>
        <button disabled={!ready} onClick={() => void session.prepare("comment")}>+ Comment</button>
        <button className="coding-run" disabled={busy} onClick={() => session.start("Run")}>▷ Run</button>
        <button type="button" aria-label="Coding actions" aria-expanded={more} onClick={() => show(!more)}>•••</button>
        {more && (
          <div className="coding-menu" role="group" aria-label="Project commands"
            onKeyDown={(event) => { if (event.key === "Escape") show(false) }}
            onClick={() => show(false)}>
            <button disabled={busy} onClick={() => session.start("Build")}>Build</button>
            <button disabled={busy} onClick={() => session.start("Run")}>Run</button>
            <button onClick={() => session.open("debug")}>Debug…</button>
            <button onClick={() => session.open("heap")}>Heap profiles</button>
            <button onClick={() => { session.open("problems"); void session.analyze() }}>Check for problems</button>
            {(["hover", "definition", "references"] as const).map((action, index) => (
              <button key={action} disabled={!ready || !supported}
                onClick={() => void session.symbol(action).catch((error) => session.report(error))}>
                {["Inspect symbol", "Go to definition", "Find references"][index]}
              </button>
            ))}
            {!supported && <small>Navigation needs a compatible language server.</small>}
            <button onClick={() => session.detach()}>Detach project</button>
            <button onClick={() => show(false)}>Close menu</button>
          </div>
        )}
      </>}
    </div>
  )
}

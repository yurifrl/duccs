import type { WorkspaceCommand } from "@duck/contracts"

import { codingCommands } from "./commands"
import { useCoding } from "./components"
import { profiles } from "./profiles"
import type { CodingSession } from "./session"

const icons = {
  keyboard: "M2 5h20v14H2z M6 9h.2m3.8 0h.2m3.8 0h.2M18 9h.2M6 12h.2m3.8 0h.2m3.8 0h.2M18 12h.2M8 15h8",
  comment: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2z M12 8v6M9 11h6",
  showTests: "M9 3h6m-5 0v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8",
  debug: "M3 4v16l11-8z M15 5l-1-2m5 2 1-2m-5 5V7a2 2 0 0 1 4 0v1m-5 1h6v4a3 3 0 0 1-6 0zm6 2h2m-2 3 2 2m-8-2-2 2",
  check: "M5 12.5l4.2 4.2L19 7",
  issue: "M12 8v5m0 3v.1M12 3 2.5 20h19z",
  run: "M6 4v16l13-8z",
  stop: "M5 5h14v14H5z",
  stepOver: "M4 12a8 8 0 0 1 16 0m0-5v5h-5M12 16a1.5 1.5 0 1 0 .01 0",
  stepIn: "M12 3v10m-5-5 5 5 5-5M12 17a1.5 1.5 0 1 0 .01 0",
  stepOut: "M12 13V3M7 8l5-5 5 5M12 17a1.5 1.5 0 1 0 .01 0",
} as const

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" stroke="currentColor"
      strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"
      fill={name === "run" || name === "stop" ? "currentColor" : "none"}>
      <path d={icons[name]} />
    </svg>
  )
}

function Action({ command, icon, label, name, hint }: {
  command: WorkspaceCommand
  icon: keyof typeof icons
  label?: string
  name?: string
  hint?: boolean
}) {
  const { title, shortcut, disabled, detail, run } = command
  const caption = title + (shortcut ? " · " + shortcut : "")
  return (
    <button type="button" className={"coding-" + icon} aria-label={name ?? title}
      aria-keyshortcuts={shortcut?.replace("Ctrl", "Control")} title={caption + " — " + (disabled ?? detail)}
      disabled={!!disabled} onClick={run}>
      <Icon name={icon} />
      {label && <span>{label}</span>}
      {hint && <kbd>{shortcut?.replace("+Enter", " ↵")}</kbd>}
    </button>
  )
}

export function Toolbar({ session }: { session: CodingSession }) {
  const { project, view, live, checking } = useCoding(session)
  const actions = codingCommands(session)
  const runs = project?.runs
  const issue = live?.issues.some((item) => item.severity === "error")
  const check = checking ? "Checking…" : issue ? "Errors" : live ? "Checked" : "Check"
  return (
    <div className="coding-controls" role="group" aria-label="Coding actions">
      <button type="button" aria-label="Command palette" title="Command palette · Ctrl+K or ⌘K"
        aria-haspopup="dialog" onClick={view.openCommands}><Icon name="keyboard" /></button>
      {project && <>
        {project.pins && <Action command={actions.comment} icon="comment" />}
        <Action command={actions.showTests} icon="showTests" />
      </>}
      <button type="button" className="coding-project-button" onClick={actions.project.run}
        aria-label={actions.project.title} title={actions.project.detail}>
        {project ? <>
          {profiles[project.selection.language].name}
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor">
            <path d="m2 4 4 4 4-4" />
          </svg>
        </> : actions.project.title}
      </button>
      {runs && (runs.paused ? <>
        <Action command={actions.stepOver} icon="stepOver" name="Step over line" />
        <Action command={actions.stepIn} icon="stepIn" />
        <Action command={actions.stepOut} icon="stepOut" name="Step out of function" />
        <Action command={actions.stop} icon="stop" name="Stop debugging" />
        <Action command={actions.debug} icon="run" name="Continue debugging" label="Continue" hint />
      </> : <>
        <Action command={actions.debug} icon="debug" />
        <Action command={actions.check} icon={issue ? "issue" : "check"} label={check} name="Check project" />
        {runs.task ? <Action command={actions.stop} icon="stop" label="Stop" name="Stop job" /> :
          <Action command={actions.run} icon="run" label="Run" hint />}
      </>)}
    </div>
  )
}

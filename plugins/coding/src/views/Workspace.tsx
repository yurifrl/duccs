import { useState } from "react"
import { CODING_LIMITS, type ChannelWorkspace, type CodingConsent, type DuckSpec, codingGrant, isLibraryWorkspaceId, workspaceGrant } from "@duck/contracts"

import { actionEnabled, selectionLimit, suggestionRead } from "../permissions"
import { languageOf, profiles, type ProjectDraft, targetOf } from "../profiles"
import type { CodingSession } from "../session"
import type { Extra, Preview } from "../preview"

export function ProjectPicker({ session, initial }: { session: CodingSession; initial: ProjectDraft }) {
  const [entry, chooseEntry] = useState(initial.entry)
  const [paths, include] = useState(initial.paths)
  const language = languageOf(entry)!
  const workspace = session.view.editor.workspace(initial.workspaceId)
  const library = isLibraryWorkspaceId(initial.workspaceId)
  return (
    <form className="coding-project" onSubmit={(event) => {
      event.preventDefault()
      void session.attach({ ...initial, entry, paths })
    }}>
      <div className="coding-row">
        <strong>{workspace?.name} · {profiles[language].name}</strong>
        <label>Entry file <select value={entry} onChange={(event) => {
          const next = event.target.value
          chooseEntry(next)
          include(languageOf(next) === "rust" ? [next] : [...new Set([next, ...paths.filter((path) => path !== entry)])])
        }}>
          {initial.candidates.filter(languageOf).map((path) => <option key={path}>{path}</option>)}
        </select></label>
        <small>{targetOf(language)}</small>
      </div>
      <p>{library ? "Browser tools use the current text of this library file." : <>
          Only checked files enter the browser tools. Include required headers and dependencies.
          {language === "rust" && " This Rust release accepts a single source file."}
        </>}
        {" "}{profiles[language].debugNotice}</p>
      <div className="coding-inputs">
        {initial.candidates.map((path) => (
          <label key={path}>
            <input type="checkbox" checked={paths.includes(path)} disabled={path === entry || language === "rust"}
              onChange={(e) => include(e.target.checked ? [...paths, path] : paths.filter((item) => item !== path))} />
            <code>{path}</code>
          </label>
        ))}
      </div>
      {!!session.project?.runs.tests.length && <p className="hint">
        Attaching a project clears the test cases for <code>{session.project.selection.entry}</code> in this window.
      </p>}
      <div className="coding-row">
        <button className="accent" type="submit" disabled={!!session.pending || !workspace}>Attach project</button>
        <button type="button" onClick={() => session.cancelPicker()}>Cancel</button>
        <small>{paths.length} selected{!library && " · watches unchanged"}</small>
      </div>
    </form>
  )
}

function destination(session: CodingSession, duck: DuckSpec) {
  const model = duck.model ?? session.view.defaultModel
  return duck.driver ? "Driver " + duck.driver : model ? model.provider + " / " + model.model : "No model selected"
}

function recipientDetails(session: CodingSession, duck: DuckSpec, workspace?: ChannelWorkspace) {
  const grant = workspace && workspaceGrant(workspace, duck.id)
  const access = duck.capabilities.map((capability) => capability.id)
  const permissions = [
    grant && grant.access !== "none" && "workspace " + grant.access,
    grant?.context && "watched context",
    access.includes("files.read") && "file tools",
    access.includes("workspace") && "own folders",
    access.includes("shell") && "shell",
  ].filter(Boolean)
  return [destination(session, duck), ...permissions].join(" · ")
}

export function SharePreview({ session, preview }: { session: CodingSession; preview: Preview }) {
  const { anchor, intent, options } = preview
  const { view } = session
  const workspace = view.editor.workspace(anchor.workspaceId)
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const [included, setIncluded] = useState(new Set<Extra>())
  const eligible = view.ducks.filter((duck) => selectionLimit(duck) >= preview.text.length)
  const [selected, setSelected] = useState(eligible.map((duck) => duck.id))
  const recipients = eligible.filter((duck) => selected.includes(duck.id))
  const privateQuestion = intent === "ask"
  const optional = [
    ["build", "Build diagnostics and output", options.build?.buildId],
    ["debug", "Paused stack, variables and memory", options.debug?.state.id],
    ["memory", "Run memory · " + options.memory?.bytes.length + " bytes at 0x" +
      options.memory?.offset.toString(16), options.memory?.runId],
    ["heap", "Current heap report", options.heap?.report.id],
  ] as const

  async function send() {
    setSending(true)
    try {
      if (privateQuestion) {
        const detail = recipients.map((duck) => duck.name + " · " + recipientDetails(session, duck, workspace)).join(", ")
        await session.share(preview, recipients.map((duck) => duck.id), detail, included)
      } else await session.publish(preview, text.trim())
    } catch (error) {
      session.report(error)
    } finally { setSending(false) }
  }

  return (
    <form className="coding-preview" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <div className="coding-row">
        <strong>{privateQuestion ? "Attach a private selection" : "Publish to this room"}</strong>
        <code>{preview.label} · {anchor.from}–{anchor.to}</code>
      </div>
      {privateQuestion ? <>
        <pre>{preview.text}</pre>
        <p>Selected models receive this excerpt and can use granted tools. The room sees your question and their replies.
          Send within {CODING_LIMITS.claimMs / 1000}s. Access lasts up to {CODING_LIMITS.lifetimeMs / 60000} minutes.</p>
        <div className="coding-inputs">
          {view.ducks.map((duck) => {
            const allowed = eligible.includes(duck)
            const reason = duck.blind ? "blind" : selectionLimit(duck) ? "selection too long" : "needs coding.context"
            return (
              <label key={duck.id}>
                <input type="checkbox" disabled={!allowed} checked={allowed && selected.includes(duck.id)}
                  onChange={(event) => setSelected(event.target.checked ? [...selected, duck.id] : selected.filter((id) => id !== duck.id))} />
                <strong>{duck.name}</strong>
                <small>{allowed ? recipientDetails(session, duck, workspace) : reason}</small>
              </label>
            )
          })}
          {optional.map(([key, label, available]) => available && (
            <label key={key}>
              <input type="checkbox" aria-label={label} checked={included.has(key)} onChange={(event) => {
                const next = new Set(included)
                if (event.target.checked) next.add(key)
                else next.delete(key)
                setIncluded(next)
              }} />
              {label} <code>{available.slice(0, 8)}</code>
            </label>
          ))}
        </div>
        {!recipients.length && <p role="status">Choose an eligible recipient. Enable coding.context in a duck’s settings first.</p>}
      </> : <>
        <p>The path and comment are public to this room. The selection text stays in Files.</p>
        {intent === "comment" && <textarea aria-label="Review comment" rows={2} value={text}
          placeholder="Comment on this selection" onChange={(e) => setText(e.target.value)} />}
      </>}
      <div className="coding-row">
        <button type="submit" className="accent" disabled={sending || (privateQuestion ? !recipients.length :
          intent === "comment" && !text.trim())}>
          {privateQuestion ? "Attach to question" : intent === "comment" ? "Publish comment" : "Reattach"}
        </button>
        <button type="button" onClick={() => session.cancelPicker()}>Cancel</button>
      </div>
    </form>
  )
}

export function Suggestions({ session }: { session: CodingSession }) {
  const names: [CodingConsent["kind"], string][] = [["diagnostic", "New error"], ["trap", "Runtime trap"]]
  return (
    <details>
      <summary>Automatic suggestions</summary>
      <p>Only the matching failure goes to the selected model. This choice ends on detach.</p>
      {session.view.ducks.filter((duck) => selectionLimit(duck) > 0).map((duck) => (
        <div className="coding-row" key={duck.id}>
          <strong>{duck.name}</strong>
          <small>{destination(session, duck)}</small>
          {names.map(([kind, title]) => {
            const action = suggestionRead(kind)
            const eligible = actionEnabled(duck, action)
            return (
              <label key={kind}>
                <input type="checkbox" disabled={!eligible} checked={eligible && !!session.opted.get(kind)?.has(duck.id)}
                  onChange={(event) => void session.consent(duck.id, kind, event.target.checked)} /> {title}
                {!eligible && <small> · needs {codingGrant(action)}</small>}
              </label>
            )
          })}
        </div>
      ))}
      {session.suppressed > 0 && <p>{session.suppressed} additional failures suppressed</p>}
    </details>
  )
}

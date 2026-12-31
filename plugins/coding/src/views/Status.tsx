import { useLayoutEffect, useRef, useState } from "react"
import { FileDialog } from "@duck/ui"
import { supportsJspi } from "@wasm-idle/core/jspi"

import { useCoding } from "../components"
import { languageOf, profiles, targetOf } from "../profiles"
import type { CodingSession } from "../session"
import { Reference } from "./Reference"

function activity(session: CodingSession) {
  if (typeof Worker !== "function") return { tone: "warn", label: "Workers unavailable" }
  if (typeof WebAssembly === "undefined") return { tone: "warn", label: "Wasm unavailable" }
  const { project, live } = session
  if (project?.runs.task) return { tone: "busy", label: project.runs.status }
  if (project?.runs.paused) return { tone: "busy", label: "Paused" }
  if (project?.runs.error) return { tone: "warn", label: project.runs.status }
  if (session.checking) return { tone: "busy", label: "Checking…" }
  if (project && !live && session.error) return { tone: "warn", label: "Check unavailable" }
  if (live?.issues.length) return {
    tone: "warn", label: live.issues.length + (live.issues.length === 1 ? " diagnostic" : " diagnostics"),
  }
  return { tone: "ready", label: live ? "Checked" : "Workers available" }
}

export function Status({ session }: { session: CodingSession }) {
  const { project, view, referenceOpen, live } = useCoding(session)
  const [info, showInfo] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (referenceOpen) showInfo(false)
    if (bar.current && (referenceOpen || info)) {
      bar.current.style.setProperty("--coding-anchor", bar.current.getBoundingClientRect().left + "px")
    }
  }, [referenceOpen, info])

  const selection = project?.selection
  const file = view.editor.selection()
  if (!selection && !file) return null
  const language = selection?.language ?? languageOf(file?.path ?? "")
  const profile = language && profiles[language]
  const target = language && targetOf(language, selection?.target)
  const runs = project?.runs
  const build = runs?.lastBuild
  const current = build?.inputId === live?.input.id
  const mode = build && (build.debug ? "Debug" : "Standard")
  const { tone, label } = activity(session)
  const thread = runs?.paused?.state.threadId
  const compiler = profile && (profile.compiler === profile.name ? profile.name : profile.compiler + " · " + profile.name)
  const details = target && target + " · " + compiler

  return (
    <div className="coding-status" ref={bar}>
      <button className="coding-book" type="button" title="Reference" aria-label="Reference"
        aria-haspopup="dialog" aria-expanded={referenceOpen} onClick={() => session.toggleReference()}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.45"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M10 5Q6 2 1.5 4v12Q6 14 10 17Q14 14 18.5 16V4Q14 2 10 5v12" />
        </svg>
        <span>Reference</span>
      </button>
      <button className="coding-info" type="button" title="Toolchain information" aria-label="Toolchain information"
        aria-haspopup="dialog" aria-expanded={info} onClick={() => showInfo(true)}>
        <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"
          strokeLinecap="round" aria-hidden="true">
          <circle cx="10" cy="10" r="8.1" /><path d="M10 9v5M10 6.1v.1" />
        </svg>
      </button>
      <span className="coding-state" role="status" data-tone={tone} title={label} aria-label={label}>
        <span>{label}</span>
      </span>
      {details && <span className="coding-toolchain" title={details}><span>{target} · </span>{compiler}</span>}
      {mode && <span className="coding-mode" title={"Last build · " + mode}>{current ? mode : "Earlier input"}</span>}
      {thread !== undefined && <span className="coding-thread">Thread {thread}</span>}
      {referenceOpen ? <Reference session={session} /> : info && (
        <FileDialog title="Toolchain information" dismiss={() => showInfo(false)}>
          <dl className="coding-details">
            <dt>Project</dt><dd>{selection?.entry ?? "No project attached"}</dd>
            {profile && <>
              <dt>{selection ? "Toolchain" : "Default toolchain"}</dt><dd>{details}</dd>
              {profile.languageService && <><dt>Language service</dt><dd>{profile.languageService}</dd></>}
            </>}
            {selection && <><dt>Release</dt><dd title={selection.sysroot}>{selection.sysroot.slice(0, 12)}</dd></>}
            <dt>Web Workers</dt><dd>{typeof Worker === "function" ? "Available" : "Unavailable"}</dd>
            <dt>WebAssembly</dt><dd>{typeof WebAssembly === "undefined" ? "Unavailable"
              : supportsJspi() ? "Available with JSPI" : "Available without JSPI"}</dd>
            {runs && <><dt>Activity</dt><dd>{runs.status}</dd></>}
            {build && <><dt>Last build</dt><dd>{mode} · {build.success ? "Succeeded" : "Failed"}{!current && " · Earlier input"}</dd></>}
            {thread !== undefined && <><dt>Paused thread</dt><dd>{thread}</dd></>}
          </dl>
        </FileDialog>
      )}
    </div>
  )
}

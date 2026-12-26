import { useState } from "react"

import { codingCommands } from "../commands"
import { type CodingPanel, JobStatus, Panel, useCoding } from "../components"
import { framesOf, type Value } from "../debug"
import { profiles } from "../profiles"
import type { CodingSession } from "../session"

function Locals({ session, items, depth = 0 }: { session: CodingSession; items: Value[]; depth?: number }) {
  const runs = session.project!.runs
  return (
    <div className="coding-locals">
      {items.map((item, index) => {
        const { name, value, memoryReference: reference, variablesReference: ref } = item
        const children = runs.paused?.children.get(ref)
        return (
          <div key={name + index}>
            <div className="coding-row">
              {ref > 0 && depth < 8 ? (
                <button aria-expanded={!!children} aria-label={"Expand " + name} onClick={() => {
                  if (!children) void runs.expand(ref)
                  else { runs.paused?.children.delete(ref); session.changed() }
                }}>{children ? "▾" : "▸"} {name}</button>
              ) : <code>{name}</code>}
              <code className="status" title={item.type}>{value}</code>
              {reference && (
                <button aria-label={"View memory for " + name} onClick={() => {
                  session.open("memory")
                  void runs.readMemory(reference, 0, 4)
                }}>Memory ↗</button>
              )}
            </div>
            {children && <Locals session={session} items={children} depth={depth + 1} />}
          </div>
        )
      })}
    </div>
  )
}

export function Debug({ controller }: CodingPanel) {
  const session = useCoding(controller)
  const runs = session.project?.runs
  const [name, setName] = useState("")
  const paused = runs?.paused
  const breakpoint = runs?.breakpoint
  const actions = codingCommands(session)
  return (
    <Panel session={session}>
      <JobStatus session={session} />
      {runs && (!paused ? <>
        <p>Click the gutter or press F9 to set a breakpoint. Debug starts a fresh build with symbols.
          {" "}{session.project && profiles[session.project.selection.language].debugNotice}</p>
        <div className="coding-row">
          <label>Function <input value={name} placeholder="Function name" size={14} onChange={(e) => setName(e.target.value)} /></label>
          <button disabled={!name.trim() || !!runs.task} onClick={() => {
            runs.breakpoint = { name: name.trim() }
            session.changed()
          }}>Set breakpoint</button>
          {breakpoint && <code>{"path" in breakpoint ? breakpoint.path + ":" + breakpoint.line : breakpoint.name}</code>}
          <button className="accent" title={actions.debug.detail} disabled={!!actions.debug.disabled}
            onClick={actions.debug.run}>Start debug</button>
        </div>
        {session.project?.selection.language === "zig" && <p>Experimental · Zig startup can exceed 12 seconds.</p>}
      </> : <>
        <div className="coding-row">
          {[actions.debug, actions.stepOver, actions.stepIn, actions.stepOut, actions.stop].map((action) => (
            <button key={action.title} disabled={!!action.disabled} title={action.shortcut}
              onClick={action.run}>{action === actions.stepIn ? "Step in" : action.title}</button>
          ))}
          <small>Thread {paused.state.threadId} · stop {paused.state.id.slice(0, 8)}</small>
        </div>
        <div className="coding-columns">
          <div>
            <h4>Stack</h4>
            <div className="coding-list">
              {framesOf(paused.launch, paused.state).map((frame, index) => (
                <button key={frame.id} aria-pressed={paused.frameId === frame.id} onClick={() => {
                  void runs.selectFrame(frame.id)
                  if (frame.path && frame.line > 0 && runs.output) {
                    const point = { line: frame.line - 1, character: 0 }
                    void session.reveal(runs.output.input, { path: frame.path, start: point, end: point })
                      .catch((error) => session.report(error))
                  }
                }}>
                  <small>{index}</small> {frame.name} <code>{frame.path ? frame.path + ":" + frame.line : "external"}</code>
                </button>
              ))}
            </div>
          </div>
          <div>
            <h4>Locals</h4>
            <Locals session={session} items={paused.locals} />
            {!paused.locals.length && <p>No local values in this frame.</p>}
            <small>Expand a field to inspect it. Expression watches are unavailable.</small>
          </div>
        </div>
      </>)}
    </Panel>
  )
}

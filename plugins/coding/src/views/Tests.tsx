import { memo, useMemo, useState } from "react"

import type { Runs } from "../builds"
import { type TestCase, type TestResult, testCaseError, testFields } from "../cases"
import { type CodingPanel, Panel, useCoding } from "../components"

const caseScope = "Cases stay in this window while the project is attached."

const labels = {
  ready: "Ready", running: "Running", queued: "Queued", passed: "✓ Pass", failed: "× Fail",
  error: "Error", cancelled: "Cancelled", stale: "Stale",
} satisfies Record<TestResult["status"] | "ready" | "stale", string>

const Comparison = memo(function Comparison({ test, result }: { test: TestCase; result?: TestResult }) {
  return (
    <table className="coding-comparison" aria-label={`Results for ${test.name}`}>
      <thead><tr><th>Stream</th><th>Expected</th><th>Actual</th></tr></thead>
      <tbody>{testFields.map((field) => {
        const actual = result?.[field]
        const different = actual !== undefined && actual !== test[field]
        return (
          <tr key={field}>
            <th scope="row">{field === "exitCode" ? "Exit" : field}</th>
            <td><code>{Number.isNaN(test[field]) ? "—" : JSON.stringify(test[field])}</code></td>
            <td className={different ? "issue" : undefined} aria-description={different ? "Differs from expected" : undefined}>
              {actual === undefined ? <span aria-label="No result">—</span>
                : actual === null ? "No exit status" : <code>{JSON.stringify(actual)}</code>}
            </td>
          </tr>
        )
      })}</tbody>
    </table>
  )
})

function inputs(test: TestCase) {
  const args = test.args.map((arg) => !arg || /[\s"\\]/.test(arg) ? JSON.stringify(arg) : arg)
  if (test.stdin) args.push("stdin " + JSON.stringify(test.stdin))
  return args.join(" ")
}

function CaseEditor({ test, runs }: { test: TestCase; runs: Runs }) {
  const { id, name, args, exitCode } = test
  const lines = args.join("\n")
  return (
    <div className="coding-case-editor" spellCheck={false}>
      <label>Case name
        <input autoFocus value={name} onChange={(e) => runs.updateTest(id, { name: e.currentTarget.value })} />
      </label>
      <label>Expected exit
        <input type="number" step={1} value={Number.isNaN(exitCode) ? "" : exitCode}
          onChange={(e) => runs.updateTest(id, { exitCode: e.currentTarget.valueAsNumber })} />
      </label>
      <div>
        <label>Arguments (one per line)
          <textarea rows={2} value={lines} onChange={(e) => {
            const value = e.currentTarget.value
            runs.updateTest(id, { args: value ? value.split("\n") : [] })
          }} />
        </label>
        {!lines && <label className="coding-empty-argument">
          <input type="checkbox" checked={args.length === 1}
            onChange={(e) => runs.updateTest(id, { args: e.currentTarget.checked ? [""] : [] })} />
          Pass one empty argument
        </label>}
      </div>
      {(["stdin", "stdout", "stderr"] as const).map((field) => (
        <label key={field}>{field === "stdin" ? "stdin" : "Expected " + field}
          <textarea rows={2} value={test[field]}
            onChange={(e) => runs.updateTest(id, { [field]: e.currentTarget.value })} />
        </label>
      ))}
      <small>Spaces and trailing newlines count. {caseScope}</small>
      <button className="issue" aria-label={`Remove ${name}`} onClick={() => runs.removeTest(id)}>Remove case</button>
    </div>
  )
}

export function Tests({ controller }: CodingPanel) {
  const session = useCoding(controller)
  const { project, live } = session
  return (
    <Panel session={session}>
      {project ? <Cases key={project.attachmentId} runs={project.runs} entry={project.selection.entry} inputId={live?.input.id} />
        : <p>Finish choosing a project in Problems to run tests.</p>}
    </Panel>
  )
}

function Cases({ runs, entry, inputId }: { runs: Runs; entry: string; inputId?: string }) {
  const [editing, setEditing] = useState<string>()
  const tests = runs.tests
  const prepared = useMemo(() => tests.map((test) => ({
    test, error: testCaseError(test), summary: inputs(test),
  })), [tests])
  const cases = prepared.map(({ test, error, summary }) => {
    const result = runs.testResults.get(test.id)
    const stale = result?.inputId && result.inputId !== inputId &&
      (result.status === "passed" || result.status === "failed" || result.status === "error")
    const state: keyof typeof labels = stale ? "stale" : result?.status ?? "ready"
    return { test, result, state, summary, error, notice: error ?? (result?.status === "error" ? result.error : undefined) }
  })
  const busy = !!runs.task || !!runs.paused
  const passed = cases.filter(({ state }) => state === "passed").length
  const canRun = !busy && cases.some(({ error }) => !error)
  return (
    <div className="coding-tests">
      <div className="coding-tests-bar">
        <code>{entry}</code>
        <strong role="status">{passed} of {cases.length} passed</strong>
        <button title="Add case" onClick={() => setEditing(runs.addTest().id)}>+ Case</button>
        {runs.task?.name === "Tests" ? <button onClick={() => runs.cancel()}>Cancel tests</button> :
          <button className="coding-test-run" disabled={!canRun}
            onClick={() => void runs.runTests()}>Run tests</button>}
      </div>
      {runs.paused && <p>Stop the debugger to run tests.</p>}
      {!cases.length && <p>Add a case to check output and exit status. {caseScope}</p>}
      <div className="coding-test-list">
        {cases.map(({ test, result, state, error, summary, notice }) => {
          const { id, name } = test
          const open = editing === id
          return (
            <article key={id} aria-label={name} data-state={state}>
              <header>
                <code aria-live="polite" title={result?.error}>{labels[state]}</code>
                <strong>{name || "Unnamed case"}</strong>
                <code>{summary}</code>
                <div className="coding-test-actions">
                  <button aria-label={open ? `Done editing ${name}` : `Edit ${name}`} aria-expanded={open}
                    onClick={() => setEditing(open ? undefined : id)}>{open ? "Done" : "Edit"}</button>
                  <button aria-label={`Run ${name}`} disabled={busy || !!error}
                    onClick={() => void runs.runTests(id)}>Run</button>
                </div>
              </header>
              {open && <CaseEditor test={test} runs={runs} />}
              {notice && <p role="alert" className="issue">{notice}</p>}
              {state === "stale" && <p className="hint">These results are from an earlier input.</p>}
              <Comparison test={test} result={result} />
            </article>
          )
        })}
      </div>
    </div>
  )
}

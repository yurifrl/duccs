import type { WorkspaceCommand } from "@duck/contracts"
import type { CodingSession } from "./session"

/** The toolbar, palette and Debug panel all evaluate these against the same live session. */
export function codingCommands(session: CodingSession) {
  const { project, view } = session
  const runs = project?.runs
  const attached = project ? undefined : "Choose a project first"
  const busy = runs?.task ? runs.task.name + " in progress" : undefined
  const stopped = runs?.paused
  const launch = attached ?? busy ?? (stopped && "Stop debugging first")
  const step = busy ?? (!stopped ? "Pause at a breakpoint first" : undefined)
  const file = session.currentFile()
  const needsFile = !file ? "Open a project file first" : undefined
  const needsSymbols = needsFile ?? (!session.languageService
    ? "Symbol navigation is unavailable for this language" : undefined)
  const symbol = (action: "hover" | "definition" | "references") =>
    void session.symbol(action).catch((error) => session.report(error))
  const selected = view.editor.selection()
  const folder = project?.selection.workspaceId ?? selected?.workspaceId

  return {
    run: {
      title: "Run", detail: "Build and run the current project", shortcut: "Ctrl+Enter", disabled: launch,
      run: () => session.start("Run"),
    },
    check: {
      title: "Check", detail: "Refresh diagnostics in Problems", shortcut: "Ctrl+Shift+Enter", disabled: attached ?? busy,
      run() { session.open("problems"); void session.analyze() },
    },
    debug: {
      title: stopped ? "Continue" : "Debug", shortcut: "F5",
      detail: stopped ? "Resume execution" : runs?.breakpoint ? "Run to the breakpoint" : "Build with symbols and stop in main",
      disabled: attached ?? busy,
      run() {
        if (!runs) return
        if (runs.paused) {
          session.open("debug")
          void runs.step("continue")
        } else {
          runs.breakpoint ??= { name: "main" }
          session.start("Debug")
        }
      },
    },
    stop: {
      title: "Stop", detail: stopped ? "End the debugging session" : "Cancel the current job",
      shortcut: "Shift+F5", disabled: !runs?.task && !stopped ? "Nothing running" : undefined,
      run() {
        if (runs?.task) runs.cancel()
        else void runs?.closeDebugger()
      },
    },
    stepOver: {
      title: "Step over", detail: "Execute the current line", shortcut: "F10", disabled: step,
      run: () => { void runs?.step("next") },
    },
    stepIn: {
      title: "Step into", detail: "Enter the next function call", shortcut: "F11", disabled: step,
      run: () => { void runs?.step("stepIn") },
    },
    stepOut: {
      title: "Step out", detail: "Return to the caller", shortcut: "Shift+F11", disabled: step,
      run: () => { void runs?.step("stepOut") },
    },
    breakpoint: {
      title: "Toggle breakpoint", detail: "Set or clear this line for the next debug run", shortcut: "F9", disabled: needsFile,
      run() {
        const line = view.editor.cursorLine?.()
        if (line) session.breakpoint(line)
      },
    },
    tests: {
      title: "Run tests", detail: "Check output and exit status for every case", shortcut: "Ctrl+Alt+Enter",
      disabled: launch ?? (!runs?.tests.length ? "Add a test case first" : undefined),
      run() { session.open("tests"); void runs?.runTests() },
    },
    showTests: { title: "Show Tests", detail: "View or edit program test cases", run: () => session.open("tests") },
    build: { title: "Build", detail: "Compile without running", disabled: launch, run: () => session.start("Build") },
    showDebug: { title: "Show Debug", detail: "Breakpoints, stack and locals", run: () => session.open("debug") },
    output: { title: "Show Output", detail: "View the last build and run", run: () => session.open("output") },
    memory: { title: "Show Memory", detail: "Inspect a snapshot or paused program", run: () => session.open("memory") },
    heap: { title: "Heap profiles", detail: "Record or import a heap report", run: () => session.open("heap") },
    complete: {
      title: "Autocomplete", detail: "Complete at the cursor", shortcut: "Ctrl+Space",
      disabled: selected && view.editor.complete ? undefined : "Open an editor first",
      run: () => view.editor.complete?.(),
    },
    inspect: {
      title: "Inspect symbol", detail: "Show type and documentation", shortcut: "Ctrl+I", disabled: needsSymbols,
      run: () => symbol("hover"),
    },
    definition: {
      title: "Go to definition", detail: "Open the symbol declaration", shortcut: "F12", disabled: needsSymbols,
      run: () => symbol("definition"),
    },
    references: {
      title: "Find references", detail: "List uses in this project", shortcut: "Shift+F12", disabled: needsSymbols,
      run: () => symbol("references"),
    },
    reference: {
      title: "Library reference", detail: "Search examples for this language", run: () => session.toggleReference(),
    },
    comment: {
      title: "Add review comment", detail: "Discuss the selected code in this room", disabled: needsFile,
      run: () => { void session.prepare("comment") },
    },
    project: {
      title: project ? "Project files" : "Use as project", detail: "Choose the entry point and source files",
      run() { if (folder) session.selectProject(folder); else session.open("problems") },
    },
    detach: { title: "Detach project", detail: "Stop jobs and close this project in this window", run: () => session.detach() },
  } satisfies Record<string, WorkspaceCommand>
}

export function paletteCommands(session: CodingSession): WorkspaceCommand[] {
  const actions = codingCommands(session)
  if (session.project) return Object.values(actions).filter((action) => action !== actions.comment || !!session.project?.pins)
  return session.view.editor.selection() ? [actions.project, actions.complete, actions.reference] : []
}

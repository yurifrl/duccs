import { afterAll, beforeAll, expect, spyOn, test } from "bun:test"
import {
  type ChannelWorkspace, type EditorBuffer, type EventPayloads, type WorkspaceView,
  codingActions, DuckDefinitionSchema, duckFromDefinition, libraryWorkspace,
} from "@duck/contracts"
import { act, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { panelOwners } from "./panels"
import { panels, workspace } from "./view"
import { ProjectPicker, Suggestions } from "./views/Workspace"

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register({ url: "http://localhost/" })
  unregister = () => GlobalRegistrator.unregister()
})
afterAll(async () => unregister())

const selected = { workspaceId: "ws", entry: "main.c", paths: ["main.c", "record.h"], candidates: ["main.c", "record.h"] }

function setup() {
  const lifetime = new AbortController()
  const link: ChannelWorkspace = {
    id: "ws", name: "Records", root: "/project", roomId: "room", kind: "dir", watches: [], grants: [],
  }
  const sources = new Map<string, EditorBuffer>(selected.paths.map((path, index) => {
    const text = index === 0 ? "int n;" : "unsigned n;"
    return ["/project/" + path, { fileId: path, text, base: text, dirty: false, revision: 1, conflict: false }]
  }))
  const duck = duckFromDefinition(DuckDefinitionSchema.parse({
    name: "Ada", instructions: "Explain", capabilities: ["coding.context", "coding.language"],
  }), "ada", "custom")
  let onPatch: ((data: EventPayloads["patch"]) => void) | undefined
  let onEdit: (() => void) | undefined
  let linked = true
  const calls: string[] = []
  const view: WorkspaceView = {
    pluginId: "coding", signal: lifetime.signal, ducks: [duck], reviews: [], logEpoch: 0,
    room: { id: "room", name: "Lab", duckIds: ["ada"], fanOutPerSave: 1 },
    editor: {
      workspaces: () => linked ? [link] : [],
      workspace: (id) => linked && id === link.id ? link : undefined,
      buffer: (path) => sources.get(path),
      selection: () => ({ workspaceId: "ws", fileId: "main.c", path: "/project/main.c", revision: 1, from: 4, to: 5 }),
      async readFile(path) {
        const source = sources.get(path)!
        return { path, text: source.base, fileId: source.fileId, truncated: false }
      },
      async browse() { throw new Error("Should not browse when the project is known.") },
      reveal() {}, async open() {},
      subscribe(listener) { onEdit = listener; return () => { onEdit = undefined } },
    },
    async send() { throw new Error("No ordinary commands expected.") },
    subscribe(event, handler) {
      if (event === "patch") onPatch = handler as typeof onPatch
      return () => { onPatch = undefined }
    },
    onPrivate() { return () => {} },
    async invoke(name) {
      calls.push(name)
      if (name === "coding.connect") return { ok: true, payload: { attachmentId: "attachment", actions: codingActions, limits: {}, logEpoch: 0 } }
      if (name === "coding.lease") return { ok: false, error: { code: "busy", message: "Capacity reached." } }
      return { ok: true, payload: null }
    },
    notify() {}, reviewStatus() {}, openThread() {}, activate() {}, compose() {},
  }
  const session = workspace(view)
  return { session, lifetime, view, sources, calls,
    edit: () => onEdit?.(), unlink() { linked = false; onEdit?.() }, patch: (change: EventPayloads["patch"]) => onPatch?.(change),
    subscribed: () => !!(onPatch || onEdit),
  }
}

/** Only the manifest fetch is simulated. The controller still checks the real capture and operation schemas. */
async function trial(check: (state: ReturnType<typeof setup>) => Promise<void>) {
  const manifest = Object.assign(async () => Response.json({ files: [] }), { preconnect() {} })
  const fetchManifest = spyOn(globalThis, "fetch").mockImplementation(manifest)
  const state = setup()
  try {
    await check(state)
  } finally {
    state.lifetime.abort()
    fetchManifest.mockRestore()
  }
  expect(state.subscribed()).toBe(false)
}

test("a picker cancelled during connect returns the lease, without starting tools or opening a project", () =>
  trial(async ({ session, view, calls }) => {
    const invoke = view.invoke
    const connected = Promise.withResolvers<void>()
    const gate = Promise.withResolvers<void>()
    view.invoke = async (...args) => {
      if (args[0] === "coding.connect") {
        connected.resolve()
        await gate.promise
      }
      return invoke(...args)
    }
    const attaching = session.attach(selected)
    await connected.promise
    session.cancelPicker()
    gate.resolve()
    await attaching
    expect(calls).toEqual(["coding.connect", "coding.detach"])
    expect(session.project).toBeUndefined()
    expect(session.pending).toBeUndefined()
  }))

test("dismissing a rejected check leaves the panel idle until a new edit or retry", () =>
  trial(async ({ session, sources, edit }) => {
    await session.attach(selected)
    const check = session.analyze()
    expect(session.checking).toBe(true)
    await check
    expect(session.error).toBe("Capacity reached.")
    session.error = undefined
    expect(session.checking).toBe(false)
    sources.get("/project/main.c")!.revision++
    edit()
    expect(session.checking).toBe(true)
    session.detach()
    expect(session.checking).toBe(false)
  }))

test("an inactive header edit invalidates a delayed hover and unlink tears down the controller", () =>
  trial(async ({ session, sources, edit, unlink, calls }) => {
    await session.attach(selected)
    const project = session.project!
    expect(project).toBeDefined()
    await session.analyze()
    expect(session.error).toBe("Capacity reached.")
    const started = Promise.withResolvers<void>()
    const reply = Promise.withResolvers<void>()
    project.jobs.language = async () => {
      started.resolve()
      await reply.promise
      return { contents: "unsigned" }
    }
    const hover = session.symbol("hover")
    await started.promise
    const header = sources.get("/project/record.h")!
    Object.assign(header, { revision: 2, dirty: true, text: "unsigned short n;" })
    edit()
    reply.resolve()
    await expect(hover).rejects.toMatchObject({ code: "stale" })
    expect(session.result).toBeUndefined()
    unlink()
    expect(project.signal.aborted).toBe(true)
    expect(session.project).toBeUndefined()
    expect(calls.filter((op) => op === "coding.detach")).toHaveLength(1)
  }))

test("a changed grant or removed member clears old consent even when the answer is delayed", () =>
  trial(async ({ session, view, patch }) => {
    await session.attach(selected)
    const ui = renderToStaticMarkup(<Suggestions session={session} />)
    expect(ui).toContain("needs coding.build")
    expect(ui).not.toContain("needs coding.language")
    await session.consent("ada", "diagnostic", true)
    expect(session.opted.get("diagnostic")?.has("ada")).toBe(true)
    patch({ changes: [{ id: "ada", kind: "duck-spec", version: 2, body: view.ducks[0] }] })
    expect(session.opted.get("diagnostic")?.has("ada")).toBe(false)
    const okay = Promise.withResolvers<void>()
    const invoke = view.invoke
    view.invoke = async (...args) => {
      if (args[0] === "coding.consent") await okay.promise
      return invoke(...args)
    }
    const pending = session.consent("ada", "diagnostic", true)
    patch({ changes: [{ id: "room", kind: "room", version: 2, body: { ...view.room, duckIds: [] } }] })
    okay.resolve()
    await pending
    expect(session.opted.get("diagnostic")?.has("ada")).toBe(false)
  }))

async function renderView(content: ReactNode) {
  const { createRoot } = await import("react-dom/client")
  const element = document.createElement("div")
  document.body.append(element)
  const root = createRoot(element)
  const button = (name: string) => Array.from(element.querySelectorAll("button"))
    .find((item) => (item.getAttribute("aria-label") ?? item.textContent) === name)!
  const prior = Reflect.get(globalThis, "IS_REACT_ACT_ENVIRONMENT")
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  await act(async () => root.render(content))
  return {
    element, button,
    click: (name: string) => act(async () => button(name).click()),
    change: (label: string, value: string) => act(async () => {
      const row = Array.from(element.querySelectorAll("label")).find(item => item.textContent?.startsWith(label))
      const field = row?.querySelector("input, textarea") ?? element.querySelector('[aria-label="' + label + '"]')!
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value)
      field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true }))
    }),
    async [Symbol.asyncDispose]() {
      await act(async () => root.unmount())
      Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", prior)
      element.remove()
    },
  }
}

test("the empty panel directs people to the file library without suggesting a watch", () =>
  trial(async ({ session, view }) => {
    view.editor.workspaces = () => []
    const Problems = panels.problems
    await using panel = await renderView(
      <Problems {...view} controller={session} panelId="problems" capabilityId={panelOwners.problems.owner} />,
    )
    expect(panel.element.textContent).toContain("Create a file or link one from the library")
    expect(panel.element.textContent).not.toMatch(/workspace|watch/i)
  }))

test("library projects can run, test and debug across an autosave without private capture or automatic suggestions", () =>
  trial(async ({ session, view, sources, calls }) => {
    const file = libraryWorkspace({ id: crypto.randomUUID(), name: "main.c", version: 2, roomIds: ["room"] }, "room")
    const draft = { workspaceId: file.id, entry: file.name, paths: [file.name], candidates: [file.name] }
    const text = "int n;"
    sources.set(file.root, { fileId: file.id, text, base: "", dirty: true, revision: 1, conflict: false })
    view.editor.workspace = (id) => id === file.id ? file : undefined
    view.editor.workspaces = () => [file]
    view.editor.readFile = async path => ({ path, fileId: file.id, text, truncated: false })
    view.editor.selection = () => ({ workspaceId: file.id, fileId: file.id, path: file.root, revision: 1, from: 4, to: 5 })
    view.onPrivate = () => { throw new Error("No private listener should be installed") }
    const invoke = view.invoke
    view.invoke = async (...args) => {
      if (args[0] !== "coding.connect") return invoke(...args)
      calls.push("coding.connect")
      return { ok: true, payload: { attachmentId: "attachment", actions: [], limits: {}, logEpoch: 0 } }
    }
    const picker = renderToStaticMarkup(<ProjectPicker session={session} initial={draft} />)
    expect(picker).toContain("library file")
    expect(picker).not.toContain("watch")
    await session.attach(draft)
    expect(session.project?.selection.entry).toBe(file.name)
    await session.analyze()
    await session.consent("ada", "diagnostic", true)
    await session.prepare("ask")
    expect(session.preview).toBeUndefined()
    expect(session.opted.size).toBe(0)
    expect(new Set(calls)).toEqual(new Set(["coding.connect", "coding.lease"]))
    const commands = session.commands().map((command) => command.title)
    expect(commands).toEqual(expect.arrayContaining(["Run", "Run tests", "Debug", "Step into"]))
    expect(commands).not.toContain("Add review comment")
    const Problems = panels.problems
    await using studio = await renderView(<>
      {session.toolbar()}
      <Problems {...view} controller={session} panelId="problems" capabilityId={panelOwners.problems.owner} />
    </>)
    expect(studio.element.textContent).not.toContain("Automatic suggestions")
    expect(studio.button("Add review comment")).toBeUndefined()
    for (const button of ["Run", "Debug", "Show Tests"]) expect(studio.button(button)).toBeDefined()
  }))

test("Reference opens on a project header symbol, searches offline and returns focus from the results", () =>
  trial(async ({ session, view, sources, calls }) => {
    await session.attach(selected)
    await session.analyze()
    const before = [...calls]
    sources.get("/project/record.h")!.text = "printf(private_argument);"
    view.editor.selection = () => ({ workspaceId: "ws", path: "/project/record.h", fileId: "record.h", revision: 1, from: 2, to: 2 })
    await using bar = await renderView(session.status())
    const { element, click, change } = bar
    await act(async () => session.commands().find(command => command.title === "Library reference")!.run())
    const search = element.querySelector("input")!
    const key = (key: string) => act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
    })
    expect(document.activeElement === search).toBe(true)
    expect(search.value).toBe("printf")
    expect(element.querySelector("select")?.value).toBe("c")
    expect(element.textContent).not.toContain("private_argument")
    await change("Search reference", "STRING.H overlap")
    expect(element.querySelector("h3 code")?.textContent).toBe("memcpy")
    await key("ArrowDown")
    expect(document.activeElement?.getAttribute("role")).toBe("region")
    await key("ArrowUp")
    expect(document.activeElement === search).toBe(true)
    await change("Search reference", "no matching symbol")
    expect(element.querySelector("dialog")?.textContent).toContain("No matches")
    for (const [language, symbol] of [["zig", "@intCast"], ["rust", "Option"], ["cpp", "std::vector"]] as const) {
      await change("Reference language", language)
      await change("Search reference", symbol)
      expect(element.querySelector("pre")?.textContent).toContain(symbol)
    }
    await key("Escape")
    expect(session.referenceOpen).toBe(false)
    expect(element.querySelector("dialog")).toBeNull()
    await click("Reference")
    await act(async () => element.querySelector("dialog")!.click())
    expect(session.referenceOpen).toBe(false)
    expect(calls).toEqual(before)
  }))

test("the active editor, language and breakpoint decide which commands are available", () =>
  trial(async ({ session, view, sources }) => {
    let completions = 0
    view.editor.complete = () => { completions++ }
    view.editor.cursorLine = () => 2
    const command = (shortcut: string) => session.commands().find(item => item.shortcut === shortcut)
    expect(command("F5")).toBeUndefined()
    expect(command("Ctrl+Space")?.disabled).toBeUndefined()
    const path = "/project/main.rs"
    sources.set(path, { ...sources.get("/project/main.c")!, fileId: "rust" })
    view.editor.selection = () => ({ workspaceId: "ws", fileId: "rust", path, revision: 1, from: 0, to: 0 })
    await session.attach({ workspaceId: "ws", entry: "main.rs", paths: ["main.rs"], candidates: ["main.rs"] })
    expect(command("F5")?.detail).toContain("main")
    expect(command("F11")?.disabled).toContain("breakpoint")
    expect(command("F12")?.disabled).toContain("unavailable")
    expect(command("Ctrl+I")?.disabled).toContain("unavailable")
    command("Ctrl+Space")!.run()
    expect(completions).toBe(1)
    command("F9")!.run()
    expect(session.project?.runs.breakpoint).toEqual({ path: "main.rs", line: 2 })
    expect(command("F5")?.detail).toContain("breakpoint")
    command("F9")!.run()
    expect(session.project?.runs.breakpoint).toBeUndefined()
  }))

test("project actions and Reference survive closing the last file until detach", () =>
  trial(async ({ session, view, edit }) => {
    await session.attach(selected)
    view.editor.selection = () => undefined
    edit()
    await using bar = await renderView(session.status())
    expect(bar.element.textContent).toContain("Clang")
    expect(session.commands().find(item => item.title === "Toggle breakpoint")?.disabled).toBeTruthy()
    await act(async () => session.commands().find(item => item.title === "Library reference")!.run())
    expect(bar.element.querySelector("dialog[open]")).toBeTruthy()
    await act(async () => session.detach())
    expect(bar.element.childElementCount).toBe(0)
    expect(session.commands()).toEqual([])
  }))

test("the toolchain tracks the selected compiler, real checks and builds that predate an edit", () =>
  trial(async ({ session, sources, edit, view }) => {
    await using bar = await renderView(session.status())
    const { element, click } = bar
    const text = () => element.textContent!
    expect(text()).toContain("Workers available")
    expect(text()).toContain("wasm32-wasi · Clang · C17")
    expect(text()).not.toMatch(/Threads|Sanitizer|Debug/)
    await act(async () => {
      await session.attach(selected)
      await session.analyze()
    })
    expect(text()).toContain("Check unavailable")
    const { jobs, runs } = session.project!
    jobs.build = async input => ({ id: "test", success: true, input, debug: false })
    await act(async () => runs.start("Build"))
    expect(text()).toContain("Checked")
    expect(text()).toContain("Standard")
    jobs.execute = async () => { throw new Error("Worker refused the job") }
    await act(async () => runs.start("Run"))
    expect(text()).toContain("Run failed")
    expect(text()).not.toContain("Worker refused")
    await act(async () => runs.start("Build"))
    await act(async () => {
      sources.get("/project/main.c")!.revision++
      edit()
    })
    expect(text()).toContain("Checking")
    expect(text()).toContain("Earlier input")
    await click("Toolchain information")
    expect(element.querySelector("dialog")?.textContent).toContain("main.c")
    await click("Close dialog")
    await act(async () => {
      session.detach()
      view.editor.selection = () => ({ workspaceId: "ws", path: "/project/main.rs", fileId: "main.rs", revision: 1, from: 0, to: 0 })
      edit()
    })
    expect(text()).toContain("wasm32-wasip1 · rustc · Rust 2021")
    expect(text()).not.toContain("Earlier input")
  }))

test("the bottom bar follows a test build while Output keeps the earlier debug result", () =>
  trial(async ({ session }) => {
    await session.attach(selected)
    await session.analyze()
    const { jobs, runs } = session.project!
    jobs.build = async (input, debug) => ({ id: "sample", input, debug, success: !debug })
    jobs.execute = async () => ({ stdout: "", stderr: "", exitCode: 0, capturedAt: 1 })
    runs.breakpoint = { name: "main" }
    await using bar = await renderView(session.status())
    await act(async () => runs.start("Debug"))
    expect(bar.element.textContent).toContain("Debug")
    const output = runs.output
    await act(async () => runs.runTests())
    expect(runs.output).toBe(output)
    expect(bar.element.textContent).toContain("Standard")
    expect(bar.element.textContent).not.toContain("Debug")
  }))

test("the project picker warns before replacing this window’s test cases", () =>
  trial(async ({ session }) => {
    const picker = () => renderToStaticMarkup(<ProjectPicker session={session} initial={selected} />)
    expect(picker()).not.toContain("clears the test cases")
    await session.attach(selected)
    const { runs } = session.project!
    runs.addTest()
    expect(picker()).toContain("clears the test cases")
    session.cancelPicker()
    expect(runs.tests).toHaveLength(2)
    await session.attach({ ...selected, entry: "invalid.txt" })
    expect(session.project?.runs).toBe(runs)
    expect(runs.tests).toHaveLength(2)
    await session.attach(selected)
    expect(runs.tests).toHaveLength(0)
    expect(session.project!.runs.tests).toHaveLength(1)
  }))

async function testsPanel({ session, view }: ReturnType<typeof setup>) {
  await session.attach(selected)
  await session.analyze()
  session.error = undefined
  const { jobs, runs } = session.project!
  jobs.build = async (input) => ({ id: "build", success: true, input, debug: false })
  const launch = spyOn(runs, "runTests")
  const Tests = panels.tests
  const panel = await renderView(<Tests {...view} controller={session} panelId="tests" capabilityId={panelOwners.output.owner} />)
  return {
    ...panel, jobs, runs,
    run: (name: string) => act(async () => {
      panel.button(name).click()
      await launch.mock.results.at(-1)!.value
    }),
    async [Symbol.asyncDispose]() {
      await panel[Symbol.asyncDispose]()
      launch.mockRestore()
    },
  }
}

test("Tests edits literal inputs, compares each stream and reruns a single case", () =>
  trial(async (state) => {
    await using panel = await testsPanel(state)
    const { element, jobs, runs, click, change, run } = panel
    expect(panelOwners.tests.owner).toBe(panelOwners.output.owner)
    expect(element.textContent).toContain("main.c")
    expect(element.textContent).toContain("0 of 1 passed")
    expect(element.querySelector("tbody td:last-child")?.textContent).toBe("—")
    await click("+ Case")
    await change("Case name", "One word")
    await change("Arguments", "hello\ntwo words")
    await change("stdin", " input\n")
    await change("Expected stdout", "hello\n")
    await change("Expected stderr", "warn")
    await change("Expected exit", "7")
    await click("Done editing One word")
    expect(runs.tests[1]).toMatchObject({
      name: "One word", args: ["hello", "two words"], stdin: " input\n", stdout: "hello\n", stderr: "warn", exitCode: 7,
    })

    const observed: unknown[] = []
    jobs.execute = async (_build, _signal, input) => {
      observed.push(input)
      return { stdout: "", stderr: "", exitCode: 0, capturedAt: 1 }
    }
    await run("Run tests")
    expect(observed).toHaveLength(2)
    expect(element.textContent).toContain("1 of 2 passed")
    const failed = element.querySelector("article[data-state=failed]")!
    expect(failed.textContent).toContain("× Fail")
    expect(Array.from(failed.querySelectorAll("td"), (cell) => cell.textContent))
      .toEqual(['"hello\\n"', '""', '"warn"', '""', "7", "0"])
    expect(failed.querySelectorAll("td[aria-description]").length).toBe(3)

    observed.length = 0
    await run("Run One word")
    expect(observed).toEqual([{ args: ["hello", "two words"], stdin: " input\n" }])
    await act(async () => {
      state.sources.get("/project/main.c")!.revision++
      state.edit()
    })
    expect(element.textContent).toContain("0 of 2 passed")
    expect(element.querySelectorAll("article[data-state=stale]")).toHaveLength(2)
  }))

test("Tests distinguishes no arguments from one empty argument and runs valid cases independently", () =>
  trial(async (state) => {
    await using panel = await testsPanel(state)
    const { jobs, click, button, run, change, element } = panel
    const observed: string[][] = []
    jobs.execute = async (_build, _signal, input) => {
      if (input) observed.push(input.args)
      return { stdout: "", stderr: "", exitCode: 0, capturedAt: 1 }
    }
    await click("Edit Case 1")
    expect(element.textContent).toContain("while the project is attached")
    await run("Run Case 1")
    const toggle = element.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    await act(async () => toggle.click())
    await run("Run Case 1")
    expect(observed).toEqual([[], [""]])
    await change("Expected exit", "1.5")
    await click("+ Case")
    expect(button("Run Case 1").disabled).toBe(true)
    expect(button("Run tests").disabled).toBe(false)
    await run("Run tests")
    expect(observed).toEqual([[], [""], []])
    expect(element.textContent).toContain("1 of 2 passed")
  }))

test("Tests validates edits and supports cancellation, retry and removal", () =>
  trial(async (state) => {
    await using panel = await testsPanel(state)
    const { element, jobs, click, button, change, run } = panel
    await click("Edit Case 1")
    await change("Expected exit", "")
    expect(element.textContent).toContain("32-bit integer")
    expect(button("Run tests").disabled).toBe(true)
    expect(button("Run Case 1").disabled).toBe(true)
    await change("Expected exit", "-1")
    await click("Done editing Case 1")
    jobs.execute = async () => ({ stdout: "", stderr: "broken", exitCode: null, trap: [], capturedAt: 1 })
    await run("Run tests")
    expect(element.textContent).toContain("Runtime trap")
    expect(element.textContent).toContain("No exit status")
    expect(button("Run tests").disabled).toBe(false)
    jobs.execute = (_build, signal) => new Promise((_resolve, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), { once: true }))
    await click("Run Case 1")
    await run("Cancel tests")
    expect(element.textContent).toContain("Cancelled")
    await click("Edit Case 1")
    await click("Remove Case 1")
    expect(element.querySelector("article")).toBeNull()
    expect(element.textContent).toContain("Add a case")
    expect(button("Run tests").disabled).toBe(true)
    await click("+ Case")
    expect(button("Run tests").disabled).toBe(false)
  }))

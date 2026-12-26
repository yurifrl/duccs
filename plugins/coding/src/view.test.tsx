import { afterAll, beforeAll, expect, spyOn, test } from "bun:test"
import {
  type ChannelWorkspace, type EditorBuffer, type EventPayloads, type WorkspaceView,
  DuckDefinitionSchema, duckFromDefinition,
} from "@duck/contracts"
import { renderToStaticMarkup } from "react-dom/server"

import { workspace } from "./view"
import { Suggestions } from "./views/Workspace"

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
      if (name === "coding.connect") return { ok: true, payload: { attachmentId: "attachment", actions: [], limits: {}, logEpoch: 0 } }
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
  const fetchManifest = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ files: [] }))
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

import { expect, test } from "bun:test"
import { autocompletion, selectedCompletion } from "@codemirror/autocomplete"
import { indentUnit } from "@codemirror/language"
import { EditorState } from "@codemirror/state"
import { EditorView, runScopeHandlers } from "@codemirror/view"
import { libraryWorkspace, type ChannelWorkspace, type PluginView } from "@duck/contracts"

import { codeState, editorContributions } from "./code"
import { editorHost } from "./editor-host"
import type { BufferState } from "./file-buffers"

const linked: ChannelWorkspace = {
  id: "project", name: "Records", root: "/records", kind: "dir", roomId: "room", watches: [], grants: [],
}
const main = { path: "/records/main.c", fileId: "main", base: "int n;\r\n", truncated: false, revision: 2 }

function windowFor(tabs: BufferState[], open: () => Promise<string | undefined> = async () => undefined) {
  const current = tabs[0]
  let activations = 0
  const options = {
    linked: [linked], files: { tabs, current, open },
    async send(): Promise<never> { throw new Error("Unexpected network read") },
    showFiles() { activations++ },
  }
  const host = editorHost(linked.roomId, options)
  return { host, options, activations: () => activations }
}

test("an inactive header keeps its CodeMirror history and its own revision across tab changes", () => {
  const header = { ...main, path: "/records/record.h", fileId: "header", revision: 8,
    editor: EditorState.create({ doc: "short n;\n" }) }
  const { host, options } = windowFor([main, header])
  expect(host.access.buffer(main.path)).toMatchObject({ text: "int n;\n", dirty: false, base: main.base })
  expect(host.access.buffer(header.path)).toMatchObject({ text: "short n;\n", dirty: true, fileId: "header", revision: 8 })
  let count = 0
  const stop = host.access.subscribe(() => count++)
  host.update({ ...options, files: { ...options.files, current: header } })
  host.notify()
  expect(host.access.buffer(header.path)?.text).toBe(header.editor.doc.toString())
  expect(options.files.tabs[1]?.editor).toBe(header.editor)
  stop()
  host.notify()
  expect(count).toBe(1)
})

test("a toolbar subscribed before mount sees the first selection and its replacement", () => {
  const { host } = windowFor([main])
  const mounted = (anchor: number) => ({
    state: EditorState.create({ doc: main.base, selection: { anchor } }),
  }) as EditorView
  const starts: Array<number | undefined> = []
  const stop = host.access.subscribe(() => starts.push(host.access.selection()?.from))
  const first = host.attach(main.path, mounted(0))
  expect(starts).toEqual([0])
  const second = host.attach(main.path, mounted(4))
  first()
  expect(starts).toEqual([0, 4])
  second()
  expect(starts).toEqual([0, 4, undefined])
  stop()
})

test("the status bar and breakpoint command use the active editor’s indentation and cursor line", () => {
  const { host } = windowFor([main])
  for (const unit of ["    ", "\t", "  "]) {
    const source = "int main() {\r\n" + unit + "return 0;\r\n}\r\n"
    const base = codeState(main.path, source, false)
    const state = base.update({ selection: { anchor: base.doc.line(2).to } }).state
    const detach = host.attach(main.path, { state } as EditorView)
    expect(host.access.cursorLine?.()).toBe(2)
    expect(host.state()?.facet(indentUnit)).toBe(unit)
    expect(host.state()?.sliceDoc()).toBe(source)
    detach()
    expect(host.access.cursorLine?.()).toBeUndefined()
  }
})

test("Tab accepts the selected completion and otherwise leaves the line and focus traversal alone", async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  const { host } = windowFor([main])
  const source = "  int result = 0; return res;"
  const view = new EditorView({ state: codeState(main.path, source, false) })
  const detach = host.attach(main.path, view)
  const tab = () => runScopeHandlers(view, new KeyboardEvent("keydown", { key: "Tab" }), "editor")
  try {
    const ready = Promise.withResolvers<void>()
    view.dispatch({
      selection: { anchor: source.length - 1 },
      effects: editorContributions.reconfigure([
        autocompletion({ interactionDelay: 0 }),
        EditorView.updateListener.of(({ state }) => {
          if (selectedCompletion(state)) ready.resolve()
        }),
      ]),
    })
    expect(tab()).toBe(false)
    expect(view.state.sliceDoc()).toBe(source)
    host.access.complete!()
    await ready.promise
    expect(tab()).toBe(true)
    expect(view.state.sliceDoc()).toBe("  int result = 0; return result;")
  } finally {
    detach()
    view.destroy()
    await GlobalRegistrator.unregister()
  }
})

test("a detached view cannot clear the new view or reveal a stale selection", () => {
  const { host, options } = windowFor([main])
  const state = EditorState.create({ doc: main.base, selection: { anchor: 4, head: 5 } })
  const mounted = () => ({ state }) as EditorView
  const detach = host.attach(main.path, mounted())
  const cleanup = host.attach(main.path, mounted())
  detach()
  const selection = host.access.selection()!
  expect(selection).toEqual({ path: main.path, fileId: main.fileId, workspaceId: "project", revision: 2, from: 4, to: 5 })
  expect(() => host.access.reveal({ ...selection, revision: 1 })).toThrow("outdated")
  expect(() => host.access.reveal({ ...selection, fileId: "other" })).toThrow("outdated")
  expect(() => host.access.reveal({ ...selection, to: 999 })).toThrow("outdated")
  host.update({ ...options, linked: [] })
  expect(host.access.buffer(main.path)).toBeUndefined()
  expect(host.access.selection()).toBeUndefined()
  cleanup()
})

test("the latest open owns focus and a late read cannot reactivate an unlinked workspace", async () => {
  const gate = Promise.withResolvers<string | undefined>()
  let first = true
  const { host, options, activations } = windowFor([main], async () => {
    if (!first) return
    first = false
    return gate.promise
  })
  const old = host.access.open(main.path)
  await host.access.open("/records/record.h")
  gate.resolve(undefined)
  await old
  expect(activations()).toBe(1)
  const loading = host.access.open(main.path)
  host.update({ ...options, linked: [] })
  await expect(loading).rejects.toThrow("outside")
  await expect(host.access.browse("/other", 0)).rejects.toThrow("outside")
  await expect(host.access.readFile(main.path)).rejects.toThrow("outside")
  expect(activations()).toBe(1)
})

test("a deferred reveal ignores an invalid range or a selection superseded before mount", async () => {
  const { host } = windowFor([main])
  const state = EditorState.create({ doc: main.base })
  let focused = 0
  const view = { state, dispatch() {}, focus() { focused++ } } as unknown as EditorView
  for (const to of [999, 2.5, Number.NaN]) {
    await host.access.open(main.path, { from: 0, to })
    const detach = host.attach(main.path, view)
    await Promise.resolve()
    expect(focused).toBe(0)
    detach()
  }
  await host.access.open(main.path, { from: 0, to: 2 })
  host.attach(main.path, view)
  await host.access.open(main.path, { from: 4, to: 5 })
  expect(focused).toBe(1)
})

test("the coding host reads a single database attachment without directory or disk access", async () => {
  const file = { id: crypto.randomUUID(), roomIds: ["room"], name: "main.c", version: 7, text: main.base }
  const item = libraryWorkspace(file, "room")
  const seen: unknown[] = []
  const send = async (name: string, payload: object) => {
    seen.push([name, payload])
    return file
  }
  const { host, options } = windowFor([{ ...main, path: item.root, fileId: item.id, libraryVersion: file.version, saving: true }])
  host.update({ ...options, linked: [item], send: send as PluginView["send"] })
  const opened = await host.access.readFile(item.root)
  expect(opened).toMatchObject({ path: item.root, fileId: item.id, text: file.text, truncated: false })
  expect(host.access.buffer(item.root)).toMatchObject({ fileId: item.id, conflict: false })
  await expect(host.access.browse(item.root, 0)).rejects.toThrow("no directory")
  await expect(host.access.readFile(item.root + "/another.c")).rejects.toThrow("outside")
  const late = host.access.readFile(item.root)
  host.update({ ...options, linked: [] })
  await expect(late).rejects.toThrow("outside")
  expect(seen).toEqual(Array(2).fill(["library.read", { roomId: "room", id: file.id }]))
})

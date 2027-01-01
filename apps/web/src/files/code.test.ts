import { afterAll, beforeAll, expect, test } from "bun:test"

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
})
afterAll(() => unregister())

test("the code editor takes the editing keys ahead of its own bindings", async () => {
  const { EditorView, runScopeHandlers } = await import("@codemirror/view")
  const { codeState } = await import("./code")
  const view = new EditorView({ state: codeState("notes.txt", "one two", false), parent: document.body })
  const press = (key: string) => runScopeHandlers(view, new KeyboardEvent("keydown", { key, ctrlKey: true }), "editor")
  view.dispatch({ selection: { anchor: 3 } })
  expect(press("a")).toBe(true)
  expect(view.state.selection.main.head).toBe(0)
  view.dispatch({ selection: { anchor: 3 } })
  expect(press("k")).toBe(true)
  expect(view.state.doc.toString()).toBe("one")
  view.destroy()
})

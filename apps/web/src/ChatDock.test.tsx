import { afterAll, beforeAll, expect, test } from "bun:test"
import { readRoomLayout, type Room, type RoomLayoutUpdate, updatedRoomLayout } from "@duck/contracts"
import { act, useLayoutEffect, useRef, useState } from "react"

import type { Core } from "./connection/use-core"
import { collapsePanel, defaultLayout, type LayoutControl, mergeLayout, positionPanel, useRoomLayout, visibleLayout } from "./dock-layout"

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(async () => unregister())

const room: Room = { id: "r", name: "Room", duckIds: [], fanOutPerSave: 1 }

test("a missing contribution keeps its placement through regroup, compact projection and restart", () => {
  const layout = defaultLayout("channel")
  layout.groups.push({ id: "plugin", edge: "bottom", order: 0, size: 0.2, panels: ["coding:problems"], active: "coding:problems" })
  const keys = ["chat", "files", "pages"]
  const preset = visibleLayout(defaultLayout("channel"), [...keys, "coding:problems", "coding:debug"], "files", false)
  expect(preset.groups.map(({ edge }) => edge)).toEqual(["center", "right", "bottom"])
  expect(preset.groups.at(-1)?.panels).toEqual(["coding:problems", "coding:debug"])
  const wide = visibleLayout(layout, keys, "files", false)
  expect(wide.missing).toEqual(["coding:problems"])
  const moved = mergeLayout(layout, positionPanel(wide.groups, "chat", "left"), "chat")
  expect(visibleLayout(moved, keys, "chat", true).groups).toHaveLength(1)
  const saved = updatedRoomLayout(room, { roomId: room.id, layout: moved, expectedRevision: 0 })
  const restored = readRoomLayout({ ...room, layout: JSON.parse(JSON.stringify(saved)) })!
  const reopened = visibleLayout(restored, [...keys, "coding:problems"], "files", false)
  expect(reopened.missing).toEqual([])
  expect(reopened.groups.find(({ panels }) => panels.includes("chat"))?.edge).toBe("left")
  expect(reopened.groups.find(({ id }) => id === "plugin")?.edge).toBe("bottom")
})

test("a direct message starts with its chat in the centre, and a saved layout still wins", async () => {
  const keys = ["chat", "pages"]
  const fresh = visibleLayout(defaultLayout("direct"), keys, "chat", false)
  expect(fresh.groups.map(({ edge, panels }) => [edge, panels])).toEqual([["center", ["chat"]]])
  const opened = visibleLayout(collapsePanel(defaultLayout("direct"), "pages", false), keys, "pages", false)
  expect(opened.groups.map(({ edge, panels }) => [edge, panels])).toEqual([["center", ["chat"]], ["right", ["pages"]]])

  const { createRoot } = await import("react-dom/client")
  const root = createRoot(document.createElement("div"))
  let control!: LayoutControl
  function Layout({ room }: { room: Room }) {
    control = useRoomLayout(room, (async () => ({ ok: true, payload: null })) as unknown as Core["request"], false)
    return null
  }
  const direct: Room = { ...room, kind: "direct" }
  const moved = { ...defaultLayout("direct"), collapsed: ["sidebar"] }
  try {
    await act(async () => root.render(<Layout room={direct} />))
    expect(control.layout).toEqual(defaultLayout("direct"))
    await act(async () => root.render(<Layout room={{ ...direct, layout: { ...moved, revision: 1 } }} />))
    expect(control.layout).toEqual(moved)
  } finally {
    await act(async () => root.unmount())
  }
})

test("moving a live editor, collapsing chat and compact regrouping retain the nodes, focus and undo stack", async () => {
  const { createRoot } = await import("react-dom/client")
  const { UiProvider } = await import("@duck/ui")
  const { EditorView } = await import("@codemirror/view")
  const { history, undo } = await import("@codemirror/commands")
  const { ChatDock } = await import("./ChatDock")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  let mounts = 0
  let editor!: InstanceType<typeof EditorView>
  let control!: LayoutControl
  let server = room
  const writes: RoomLayoutUpdate[] = []
  const request = (async (_name: string, input: RoomLayoutUpdate) => {
    writes.push(input)
    const saved = updatedRoomLayout(server, input)
    server = { ...server, layout: saved }
    return { ok: true, payload: { revision: saved.revision } }
  }) as Core["request"]
  function Editor() {
    const parent = useRef<HTMLDivElement>(null)
    useLayoutEffect(() => {
      mounts++
      editor = new EditorView({ parent: parent.current!, doc: "original", extensions: [history()] })
      return () => editor.destroy()
    }, [])
    return <div ref={parent} />
  }
  function Stage({ narrow, plugin }: { narrow: boolean; plugin: boolean }) {
    const [active, activate] = useState("chat")
    control = useRoomLayout(server, request, narrow)
    const panels = [
      { key: "files", title: "Files", content: <Editor /> },
      { key: "chat", title: "Chat", content: <input aria-label="draft" defaultValue="draft" /> },
      { key: "pages", title: "Pages", content: <div id="directory">Pages</div> },
    ]
    if (plugin) panels.push({ key: "coding:problems", title: "Problems", content: <div>Problems</div> })
    return <ChatDock active={active} onActive={activate} panels={panels} control={control} narrow={narrow}>
      <button onClick={() => activate("chat")}>Chat</button>
    </ChatDock>
  }
  const render = (narrow: boolean, plugin = true) => act(async () => {
    root.render(<UiProvider><Stage narrow={narrow} plugin={plugin} /></UiProvider>)
  })
  const byLabel = (name: string) => container.querySelector<HTMLElement>(`[aria-label="${name}"]`)!
  const tab = (name: string) => container.querySelector<HTMLElement>(`[role="tab"][aria-label="${name}"]`)!
  const position = (edge: string) => act(async () => {
    const select = byLabel("Chat position") as HTMLSelectElement
    select.value = edge
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
  try {
    await render(false)
    const input = byLabel("draft")
    const page = container.querySelector("#directory")
    const code = container.querySelector(".cm-content")
    expect(!!input && !!page && !!code).toBe(true)
    // Assert the physical split too. An unsupported Dockview direction silently inserts a column.
    const split = (label: string) => byLabel(label)?.closest(".dv-split-view-container")
    expect(split("Files")?.classList.contains("dv-vertical")).toBe(true)
    expect(split("Files") === split("Problems")).toBe(true)
    expect(split("Chat")?.classList.contains("dv-horizontal")).toBe(true)
    expect(container.querySelector('[aria-label="Close Files"]')).toBeNull()
    const pagesTab = tab("Pages")
    expect(pagesTab.closest<HTMLElement>(".dv-tabs-and-actions-container")?.style.display).toBe("none")
    for (const key of ["Delete", "Backspace"]) {
      pagesTab.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
      expect(tab("Pages") === pagesTab).toBe(true)
    }
    editor.dispatch({ changes: { from: 0, insert: "unsaved " } })
    input.focus()
    await position("left")
    expect(control.layout.groups.find(({ panels }) => panels.includes("chat"))?.edge).toBe("left")
    await position("bottom")
    expect(control.layout.groups.find(({ panels }) => panels.includes("chat"))?.edge).toBe("bottom")
    await act(async () => byLabel("Hide chat").click())
    expect(!!input.closest("[hidden]")).toBe(true)
    expect(document.activeElement === byLabel("Show chat")).toBe(true)
    await act(async () => byLabel("Show chat").click())
    expect(document.activeElement === input).toBe(true)
    const saved = writes.length
    await render(true)
    const earlier = Array.from(container.querySelectorAll("button")).find((node) => node.textContent === "Move tab earlier")!
    await act(async () => earlier.click())
    expect(tab("Chat").getAttribute("aria-selected")).toBe("true")
    await act(async () => byLabel("Hide chat").click())
    await act(async () => byLabel("Show chat").click())
    expect(tab("Chat").getAttribute("aria-selected")).toBe("true")
    expect(control.layout.groups.find(({ panels }) => panels.includes("chat"))?.edge).toBe("bottom")
    expect(control.layout.groups.some(({ id }) => id === "compact")).toBe(false)
    expect(writes).toHaveLength(saved)
    await render(false, false)
    expect(container.textContent).toContain("Unavailable panels")
    expect(control.layout.groups.find(({ panels }) => panels.includes("chat"))?.edge).toBe("bottom")
    expect(input === byLabel("draft")).toBe(true)
    expect(page === container.querySelector("#directory")).toBe(true)
    expect(code === container.querySelector(".cm-content")).toBe(true)
    expect(mounts).toBe(1)
    expect(editor.state.doc.toString()).toBe("unsaved original")
    expect(undo(editor)).toBe(true)
    expect(editor.state.doc.toString()).toBe("original")
    expect(writes.map(({ expectedRevision }) => expectedRevision)).toEqual([0, 1, 2, 3])
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}, 15000)

test("folding the sidebar resizes the existing editor before the first paint", async () => {
  const { mountDock } = await import("./dock-renderer")
  const container = document.createElement("div")
  const parked = document.createElement("div")
  document.body.append(container, parked)
  let width = 1517
  Object.defineProperties(container, { clientWidth: { get: () => width }, clientHeight: { value: 992 } })
  const keys = ["files", "pages", "chat", "tool"]
  const hosts = new Map(keys.map((key) => [key, { title: key, element: document.createElement("div") }]))
  const dock = mountDock(container, parked, hosts, () => {}, () => {})
  const { groups } = visibleLayout(defaultLayout("channel"), keys, "files", false)
  try {
    dock.sync(groups, "files")
    const editor = hosts.get("files")!.element
    const panel = editor.closest<HTMLElement>(".dv-render-overlay")!
    const initial = parseFloat(panel.style.width)
    width += 235
    dock.sync(groups, "files")
    expect(panel.contains(editor)).toBe(true)
    expect(parseFloat(panel.style.width)).toBeGreaterThan(initial + 100)
    width -= 235
    dock.sync(groups, "files")
    expect(Math.abs(parseFloat(panel.style.width) - initial)).toBeLessThan(2)
  } finally {
    dock.dispose()
    container.remove()
    parked.remove()
  }
})

test("a split compact workspace can use the room strip and restore drag handles when widened", async () => {
  const { mountDock } = await import("./dock-renderer")
  const container = document.createElement("div")
  const parked = document.createElement("div")
  document.body.append(container, parked)
  const keys = ["files", "pages", "chat", "tool"]
  const hosts = new Map(keys.map((key) => [key, { title: key, element: document.createElement("div") }]))
  const dock = mountDock(container, parked, hosts, () => {}, () => {})
  const { groups } = visibleLayout(defaultLayout("channel"), keys, "files", false)
  const hidden = (key: string) => container.querySelector(`[role="tab"][aria-label="${key}"]`)
    ?.closest<HTMLElement>(".dv-tabs-and-actions-container")?.style.display === "none"
  try {
    dock.sync(groups, "files", "main")
    expect(hidden("files")).toBe(true)
    expect(hidden("pages")).toBe(true)
    expect(hidden("chat")).toBe(false)
    expect(hidden("tool")).toBe(false)
    dock.sync(groups, "pages", "main")
    expect(container.querySelector('[role="tab"][aria-label="pages"]')?.getAttribute("aria-selected")).toBe("true")
    dock.sync(groups, "pages")
    expect(hidden("files")).toBe(false)
    expect(hidden("pages")).toBe(false)
    expect(container.contains(hosts.get("pages")!.element)).toBe(true)
  } finally {
    dock.dispose()
    container.remove()
    parked.remove()
  }
})

test("unreadable layouts require intentional reset and conflicts retain both versions", async () => {
  const { createRoot } = await import("react-dom/client")
  const root = createRoot(document.createElement("div"))
  let control!: LayoutControl
  let server: Room = { ...room, layout: { schema: 888 } }
  const writes: RoomLayoutUpdate[] = []
  const request = (async (_name: string, input: RoomLayoutUpdate) => {
    writes.push(input)
    try {
      const saved = updatedRoomLayout(server, input)
      server = { ...server, layout: saved }
      return { ok: true, payload: { revision: saved.revision } }
    } catch {
      return { ok: false, error: { code: "stale", message: "A different layout won." } }
    }
  }) as Core["request"]
  function Layout() {
    control = useRoomLayout(server, request, false)
    return null
  }
  try {
    await act(async () => root.render(<Layout />))
    expect(control.unreadable).toBe(true)
    await act(async () => control.save({ ...control.layout, collapsed: ["chat"] }))
    expect(writes).toHaveLength(0)
    await act(async () => control.reset())
    expect(writes[0]?.expectedRevision).toBeNull()
    expect(control.unreadable).toBe(false)
    server = { ...server, layout: { ...defaultLayout("channel"), revision: 2, collapsed: ["sidebar"] } }
    await act(async () => control.save({ ...control.layout, collapsed: ["chat"] }))
    expect(control.error?.code).toBe("stale")
    expect(control.layout.collapsed).toEqual(["chat"])
    expect(control.stored.collapsed).toEqual(["sidebar"])
    await act(async () => control.save(control.layout, true))
    expect(writes.at(-1)?.expectedRevision).toBe(2)
    expect(control.error).toBeUndefined()
    expect(control.stored.collapsed).toEqual(["chat"])
  } finally {
    await act(async () => root.unmount())
  }
})

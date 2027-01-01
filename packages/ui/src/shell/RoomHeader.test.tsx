import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import type { WorkspaceCommand } from "@duck/contracts"
import { act, createRef } from "react"
import type { Root } from "react-dom/client"
import { RoomHeader } from "./RoomHeader"

let unregister: () => Promise<void>
let root: Root
let container: HTMLDivElement
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(() => unregister())
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function key(target: EventTarget, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options })
  act(() => { target.dispatchEvent(event) })
  return event.defaultPrevented
}

async function mount() {
  const { createRoot } = await import("react-dom/client")
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  const open = createRef<() => void>()
  const actions: string[] = []
  const states: boolean[] = []
  const listeners = new Set<() => void>()
  const commands: WorkspaceCommand[] = [
    { title: "Run", detail: "Current project", shortcut: "Ctrl+Enter", run: () => actions.push("run") },
    { title: "Stop", detail: "End job", shortcut: "Shift+F5", disabled: "Idle", run: () => actions.push("stop") },
    { title: "Debug", detail: "Pause at main", shortcut: "F5", run: () => actions.push("debug") },
  ]
  const source = {
    commands: () => commands,
    subscribe(update: () => void) {
      listeners.add(update)
      return () => { listeners.delete(update) }
    },
  }
  act(() => root.render(
    <RoomHeader title="Test" commands={[source]} openCommands={open} onSearch={(value) => states.push(value)}
      searchItems={[{ name: "main.c", kind: "File", open: () => actions.push("file") }]}>
      <textarea />
      <div data-editor-keys><div contentEditable /><input type="search" /></div>
    </RoomHeader>,
  ))
  const input = container.querySelector<HTMLInputElement>("[role=combobox]")!
  const chosen = () => container.querySelector('[aria-selected="true"]')?.getAttribute("aria-label")
  return { open, actions, states, commands, listeners, input, chosen }
}

test("the heading draws the room's label as given", async () => {
  await mount()
  expect(container.querySelector("[role=heading]")?.textContent).toBe("Test")
})

test("the toolbar and search shortcut open one picker that skips unavailable commands and still finds files", async () => {
  const { open, actions, states, input, chosen, listeners } = await mount()
  act(() => open.current!())
  expect(document.activeElement).toBe(input)
  expect(chosen()).toBe("Run")
  expect(listeners.size).toBe(1)
  key(input, "ArrowDown")
  expect(chosen()).toBe("Debug")
  key(input, "ArrowUp")
  expect(chosen()).toBe("Run")
  key(input, "ArrowUp")
  expect(chosen()).toBe("main.c")
  key(input, "Enter")
  expect(actions).toEqual(["file"])
  expect(states).toEqual([true, false])
  expect(listeners.size).toBe(0)
  expect(key(window, "k", { metaKey: true })).toBe(true)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "deBuG")
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  expect(chosen()).toBe("Debug")
  key(input, "Enter")
  expect(actions).toEqual(["file", "debug"])
})

test("a live update disables the old target and the next enabled command owns Enter", async () => {
  const { commands, actions, listeners, input, chosen } = await mount()
  key(window, "P", { ctrlKey: true, shiftKey: true })
  commands[0]!.disabled = "Running"
  commands[1]!.disabled = undefined
  act(() => { for (const listener of listeners) listener() })
  expect(chosen()).toBe("Stop")
  act(() => container.querySelector<HTMLElement>('[role=option][aria-label="Run"]')!.click())
  expect(actions).toEqual([])
  key(input, "Enter")
  expect(actions).toEqual(["stop"])
})

test("workspace shortcuts respect editor focus, other inputs, dialogs, composition, repeats and live state", async () => {
  const { commands, actions } = await mount()
  const editor = container.querySelector("[data-editor-keys] > div")!
  const chat = container.querySelector("textarea")!
  expect(key(chat, "Enter", { ctrlKey: true })).toBe(false)
  expect(key(container.querySelector("input[type=search]")!, "Enter", { ctrlKey: true })).toBe(false)
  expect(key(editor, "F5", { isComposing: true })).toBe(false)
  expect(key(editor, "F5", { repeat: true })).toBe(true)
  expect(key(editor, "F5", { shiftKey: true })).toBe(true)
  expect(actions).toEqual([])
  expect(key(editor, "Enter", { ctrlKey: true })).toBe(true)
  commands[0]!.disabled = "Already running"
  key(editor, "Enter", { ctrlKey: true })
  key(editor, "F5")
  expect(actions).toEqual(["run", "debug"])
  const modal = document.createElement("dialog")
  container.append(modal)
  modal.showModal()
  expect(key(modal, "F5")).toBe(false)
  expect(key(modal, "F1")).toBe(false)
  expect(actions).toEqual(["run", "debug"])
})

test("an editing key belongs to the text box under it, and Ctrl+K opens the picker elsewhere", async () => {
  const { states } = await mount()
  expect(key(container.querySelector("textarea")!, "k", { ctrlKey: true })).toBe(false)
  expect(key(container.querySelector("[contenteditable]")!, "k", { ctrlKey: true })).toBe(false)
  expect(states).toEqual([])
  expect(key(window, "k", { ctrlKey: true })).toBe(true)
  expect(states).toEqual([true])
})

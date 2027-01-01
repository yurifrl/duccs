import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test"
import { editsText, lineEditing } from "./line-editing"

let unregister: () => Promise<void>
let stop: () => void
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  stop = lineEditing(document)
})
afterAll(() => { stop(); return unregister() })
beforeEach(() => { document.body.innerHTML = "" })

function field<K extends "input" | "textarea">(tag: K, value: string, caret: number) {
  const element = document.createElement(tag)
  element.value = value
  document.body.append(element)
  element.setSelectionRange(caret, caret)
  return element
}
const press = (target: EventTarget, key: string, held: KeyboardEventInit = { ctrlKey: true }) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...held })
  target.dispatchEvent(event)
  return event
}

test("moves the caret in inputs and textareas, even under a view that stops keys bubbling", () => {
  const input = field("input", "one two", 3)
  expect(press(input, "a").defaultPrevented).toBe(true)
  expect(input.selectionStart).toBe(0)
  const area = field("textarea", "one\ntwo", 5)
  area.addEventListener("keydown", (event) => event.stopPropagation())
  press(area, "e")
  expect(area.selectionStart).toBe(7)
})

test("selects what a delete removes and asks the browser to delete it", () => {
  const removed: string[] = []
  const input = field("input", "one two", 3)
  document.execCommand = () => {
    removed.push(input.value.slice(input.selectionStart!, input.selectionEnd!))
    return true
  }
  press(input, "k")
  expect(removed).toEqual([" two"])
  input.readOnly = true
  input.setSelectionRange(3, 3)
  press(input, "u")
  expect(removed).toEqual([" two"])
})

test("leaves other keys and fields without a caret alone", () => {
  const input = field("input", "x", 1)
  expect(press(input, "s").defaultPrevented).toBe(false)
  const number = document.createElement("input")
  number.type = "number"
  document.body.append(number)
  const event = press(number, "a")
  expect(event.defaultPrevented).toBe(false)
  expect(editsText(event)).toBe(false)
  expect(editsText(press(document.body, "k"))).toBe(false)
})

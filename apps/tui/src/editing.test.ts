import { expect, test } from "bun:test"
import { TextareaRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { editingKeyBindings } from "./editing"

test("the terminal text box takes the editing keys", async () => {
  const setup = await createTestRenderer({ width: 40, height: 5 })
  const field = new TextareaRenderable(setup.renderer, { keyBindings: editingKeyBindings })
  setup.renderer.root.add(field)
  field.focus()
  field.insertText("one two")
  setup.mockInput.pressKey("a", { ctrl: true })
  expect(field.cursorOffset).toBe(0)
  setup.mockInput.pressKey("f", { meta: true })
  setup.mockInput.pressKey("k", { ctrl: true })
  await Bun.sleep(0)
  expect(field.plainText).toBe("one ")
  setup.renderer.destroy()
})

import { describe, expect, test } from "bun:test"
import { EDITING_KEYS } from "@duck/contracts/editing"

import { editingAction, editText } from "./editing"

const press = (key: string, held: Partial<Record<"ctrlKey" | "altKey" | "metaKey" | "shiftKey", boolean>>) =>
  editingAction({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...held })

describe("editing keys", () => {
  test("every listed key is recognised, and only with its own modifier", () => {
    for (const { key, modifier, action } of EDITING_KEYS) {
      expect(press(key, modifier === "ctrl" ? { ctrlKey: true } : { altKey: true })).toBe(action)
    }
    expect(press("a", {})).toBeUndefined()
    expect(press("a", { ctrlKey: true, shiftKey: true })).toBeUndefined()
    expect(press("a", { ctrlKey: true, altKey: true })).toBeUndefined()
    expect(press("a", { metaKey: true })).toBeUndefined()
  })

  const text = "one two\nthree four"

  test("moves within the logical line", () => {
    expect(editText("line-start", text, 12, 12)).toEqual({ caret: 8 })
    expect(editText("line-end", text, 2, 2)).toEqual({ caret: 7 })
    expect(editText("line-start", "\nx", 0, 0)).toEqual({ caret: 0 })
    expect(editText("word-back", text, 7, 7)).toEqual({ caret: 4 })
    expect(editText("word-forward", text, 3, 3)).toEqual({ caret: 7 })
    expect(editText("char-forward", "a👍🏽b", 1, 1)).toEqual({ caret: 5 })
    expect(editText("char-back", "a👍🏽b", 5, 5)).toEqual({ caret: 1 })
  })

  test("deletes to either end of the line, then joins lines", () => {
    expect(editText("delete-to-line-start", text, 12, 12)).toEqual({ remove: [8, 12] })
    expect(editText("delete-to-line-start", text, 8, 8)).toEqual({ remove: [7, 8] })
    expect(editText("delete-to-line-end", text, 2, 2)).toEqual({ remove: [2, 7] })
    expect(editText("delete-to-line-end", text, 7, 7)).toEqual({ remove: [7, 8] })
    expect(editText("delete-char-forward", text, 1, 3)).toEqual({ remove: [1, 3] })
  })
})

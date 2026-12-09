import { describe, expect, test } from "bun:test"

import { thinkingText } from "./ThinkingLine"

describe("who is thinking", () => {
  test("says nothing when nobody is", () => {
    expect(thinkingText([])).toBe("")
  })

  test("names one, two and three ducks", () => {
    expect(thinkingText(["Loop"])).toBe("Loop is thinking…")
    expect(thinkingText(["Loop", "Docs"])).toBe("Loop and Docs are thinking…")
    expect(thinkingText(["Loop", "Docs", "Canvas"])).toBe("Loop, Docs and Canvas are thinking…")
  })

  test("names two and counts the rest past three", () => {
    expect(thinkingText(["Loop", "Docs", "Canvas", "Html"])).toBe("Loop, Docs and 2 others are thinking…")
    expect(thinkingText(["a", "b", "c", "d", "e", "f"])).toBe("a, b and 4 others are thinking…")
  })
})

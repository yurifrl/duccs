import { describe, expect, test } from "bun:test"

import { rightSlotOf } from "./panel"

describe("the channel's right column", () => {
  test("holds one panel at a time, and a thread outranks the files panel (§6)", () => {
    expect(rightSlotOf(true, true)).toBe("thread")
    expect(rightSlotOf(true, false)).toBe("thread")
    expect(rightSlotOf(false, true)).toBe("files")
  })

  test("falls back to the roster when no panel is up (§6)", () => {
    expect(rightSlotOf(false, false)).toBe("roster")
  })
})

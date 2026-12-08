import { describe, expect, test } from "bun:test"

import { namesAPath, shortPath } from "./short-path"

describe("shortPath", () => {
  test("a path below the home folder reads as ~/…, and the home folder as ~ (§7)", () => {
    expect(shortPath("/Users/you/src/duck/main.go", "/Users/you")).toBe("~/src/duck/main.go")
    expect(shortPath("/Users/you", "/Users/you")).toBe("~")
    expect(shortPath("/Users/you", "/Users/you/")).toBe("~")
  })

  test("a path outside the home folder, or a home the snapshot has not named, is unchanged (§7)", () => {
    expect(shortPath("/outside/notes.md", "/Users/you")).toBe("/outside/notes.md")
    expect(shortPath("/Users/yours/src/a.ts", "/Users/you")).toBe("/Users/yours/src/a.ts")
    expect(shortPath("/Users/you/src/a.ts", undefined)).toBe("/Users/you/src/a.ts")
    expect(shortPath("/Users/you/src/a.ts", "/")).toBe("/Users/you/src/a.ts")
  })
})

describe("namesAPath", () => {
  test("an absolute path or one starting with ~/ names a place, and a fragment does not (§7)", () => {
    expect(namesAPath("/Users/you/src/a.ts")).toBe(true)
    expect(namesAPath("  ~/scratch.txt  ")).toBe(true)
    expect(namesAPath("main.go")).toBe(false)
    expect(namesAPath("~/")).toBe(true)
    expect(namesAPath("")).toBe(false)
  })
})

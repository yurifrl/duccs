import { describe, expect, test } from "bun:test"
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { watchRules } from "@duck/contracts/watch-paths"

import { CommandRefusedError } from "./client/commands"
import { readWatchedFile, writeWatchedFile } from "./files"
import { tempProject } from "./testing"

/** One throwaway tree with a watched folder, a file beside it, and the app's own data folder. */
function tree(): { root: string; work: string; dataDir: string; done: () => void } {
  const project = tempProject()
  const work = join(project.root, "work")
  mkdirSync(join(work, "src"), { recursive: true })
  writeFileSync(join(work, "src/a.ts"), "export const a = 1\n")
  writeFileSync(join(project.root, "secret.txt"), "SECRET\n")
  mkdirSync(join(project.root, ".data"))
  writeFileSync(join(project.root, ".data/duck.db"), "sqlite")
  return { root: project.root, work, dataDir: join(project.root, ".data"), done: project.done }
}

describe("the editor's file commands (§10)", () => {
  test("create and save both protect changes already on disk", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "pool.zig")
      const save = (text: string, expected: string | null) =>
        writeWatchedFile(path, text, rules, place.dataDir, expected)
      await save("original", null)
      await expect(save("", null)).rejects.toThrow()
      await save("draft", "original")
      writeFileSync(path, "external")
      await expect(save("replacement", "draft")).rejects.toThrow("Changed on disk")
      expect(readFileSync(path, "utf8")).toBe("external")
    } finally {
      place.done()
    }
  })

  test("refuses binary content instead of decoding it into a draft", async () => {
    const place = tree()
    try {
      const path = join(place.work, "binary")
      writeFileSync(path, Buffer.from([0, 255]))
      await expect(readWatchedFile(path, watchRules([place.work]), place.dataDir)).rejects.toThrow("UTF-8")
    } finally {
      place.done()
    }
  })

  test("saves and reads back a file inside a watched folder", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const path = join(place.work, "notes/day-1.md")
      const saved = await writeWatchedFile(path, "hello\n", rules, place.dataDir)
      expect(saved).toEqual({ path, bytes: 6 })
      expect(readFileSync(path, "utf8")).toBe("hello\n")
      expect(await readWatchedFile(path, rules, place.dataDir)).toEqual({
        path,
        text: "hello\n",
        truncated: false,
      })
    } finally {
      place.done()
    }
  })

  test("refuses a save whose path walks out of the watched folder with `..`", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const escaped = `${place.work}/src/../../escaped.txt`
      await expect(writeWatchedFile(escaped, "pwned\n", rules, place.dataDir)).rejects.toThrow(
        CommandRefusedError,
      )
      expect(() => readFileSync(join(place.root, "escaped.txt"))).toThrow()
    } finally {
      place.done()
    }
  })

  test("refuses a read whose path walks out of the watched folder with `..`", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const escaped = `${place.work}/src/../../secret.txt`
      await expect(readWatchedFile(escaped, rules, place.dataDir)).rejects.toThrow(
        "is not watched here, so nothing reads or saves it",
      )
    } finally {
      place.done()
    }
  })

  test("refuses a save into the app's own data folder, watched or not", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.root])
      const database = join(place.dataDir, "duck.db")
      await expect(writeWatchedFile(database, "clobbered\n", rules, place.dataDir)).rejects.toThrow(
        "is inside the app's own data folder, which nothing here reads or saves",
      )
      expect(readFileSync(database, "utf8")).toBe("sqlite")
      await expect(readWatchedFile(database, rules, place.dataDir)).rejects.toThrow(
        CommandRefusedError,
      )
    } finally {
      place.done()
    }
  })

  test("refuses a watched path that reaches a file outside through a link", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      const link = join(place.work, "escape.txt")
      symlinkSync(join(place.root, "secret.txt"), link)
      await expect(readWatchedFile(link, rules, place.dataDir)).rejects.toThrow(
        "through a link",
      )
    } finally {
      place.done()
    }
  })

  test("refuses a path that is not absolute", async () => {
    const place = tree()
    try {
      const rules = watchRules([place.work])
      await expect(readWatchedFile("src/a.ts", rules, place.dataDir)).rejects.toThrow(
        "is not a full path",
      )
    } finally {
      place.done()
    }
  })
})

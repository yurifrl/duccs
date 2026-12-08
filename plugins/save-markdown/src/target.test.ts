import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import type { SaveEntry } from "@duck/contracts"

import { markdownTarget } from "./index"
import { saveFolder } from "./paths"
import { markdownSurface, project, tableAndCode, writeSettings } from "./testing"

const scratch: { cleanup(): void }[] = []
afterEach(() => {
  for (const one of scratch.splice(0)) one.cleanup()
})

/** The bundled target over one scratch project, on a day the test names (§10). */
function target() {
  const made = project()
  scratch.push(made)
  return {
    made,
    target: markdownTarget({
      paths: made.paths,
      now: () => new Date("2026-12-06T12:00:00.000Z"),
    }),
  }
}

const message: SaveEntry = {
  kind: "message",
  title: "Reading a save",
  room: "room-1",
  parts: tableAndCode(),
}

describe("a message saved to the folder the settings name (§10)", () => {
  test("lands as front matter, the text, a table and a code fence", async () => {
    const { made, target: save } = target()
    const { path } = await save.save(message)

    expect(path).toBe(join(made.notes, "reading-a-save.md"))
    expect(readFileSync(path, "utf8")).toBe(
      [
        "---",
        'title: "Reading a save"',
        'saved: "2026-12-06T12:00:00.000Z"',
        'room: "room-1"',
        'kind: "message"',
        "---",
        "",
        "Two ways to read it.",
        "",
        "| file | why |",
        "| --- | --- |",
        "| a.ts | the entry |",
        "| b.ts | the tests \\| and more |",
        "",
        "```ts",
        "export const one = 1",
        "export const two = 2",
        "```",
        "",
      ].join("\n"),
    )
  })

  test("a second save of one title writes beside the first, never over it", async () => {
    const { made, target: save } = target()
    const first = await save.save(message)
    const written = readFileSync(first.path, "utf8")
    const second = await save.save(message)

    expect(second.path).toBe(join(made.notes, "reading-a-save-2.md"))
    expect(readFileSync(first.path, "utf8")).toBe(written)
    expect(readFileSync(second.path, "utf8")).toContain('title: "Reading a save"')
  })

  test("a folder the settings name relative resolves against the home folder", () => {
    const made = project()
    scratch.push(made)
    writeSettings(made.paths.settingsFile, { markdown: "notes/../saved" })

    expect(saveFolder(made.paths, "markdown")).toBe(join(homedir(), "saved"))
  })

  test("a folder that starts with `~/` lands in the home folder", () => {
    const made = project()
    scratch.push(made)
    writeSettings(made.paths.settingsFile, { markdown: "~/duck-notes" })

    expect(saveFolder(made.paths, "markdown")).toBe(join(homedir(), "duck-notes"))
  })

  test("a target with no folder set refuses instead of inventing one", async () => {
    const made = project()
    scratch.push(made)
    writeSettings(made.paths.settingsFile, {})
    const save = markdownTarget({ paths: made.paths })

    await expect(save.save(message)).rejects.toThrow(
      "no folder is set for the markdown save target",
    )
  })
})

describe("a surface saved to the folder the settings name (§10)", () => {
  test("names the version and copies the page it published beside the note", async () => {
    const { made, target: save } = target()
    const { surface, body } = markdownSurface("<h1>walk</h1>")
    const published = join(made.paths.pub, surface.id, `v${surface.version}`)
    mkdirSync(published, { recursive: true })
    writeFileSync(join(published, "index.html"), "<h1>walk</h1>")

    const { path } = await save.save({
      kind: "surface",
      title: "Reading a save",
      room: "room-1",
      surface: { ...surface, renderer: "html" },
      body,
    })

    expect(readFileSync(path, "utf8")).toContain('version: "1"')
    expect(readFileSync(path, "utf8")).toContain("[the page](reading-a-save/index.html)")
    expect(readFileSync(join(made.notes, "reading-a-save", "index.html"), "utf8")).toBe(
      "<h1>walk</h1>",
    )
  })

  test("a markdown surface is written as it stands", async () => {
    const { made, target: save } = target()
    const { surface, body } = markdownSurface("# Reading a save\n")
    const { path } = await save.save({
      kind: "surface",
      title: "Reading",
      room: "room-1",
      surface,
      body,
    })

    expect(path).toBe(join(made.notes, "reading.md"))
    expect(readFileSync(path, "utf8")).toEndWith("---\n\n# Reading a save\n")
  })
})

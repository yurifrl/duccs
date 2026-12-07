import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import type { MessagePart, Surface } from "@duck/contracts"

import { copyPage } from "./copy-page"
import { frontMatter, renderParts, renderSurface, slug } from "./markdown"
import { markdownSurface, project, tableAndCode } from "./testing"

const scratch: { cleanup(): void }[] = []
afterEach(() => {
  for (const one of scratch.splice(0)) one.cleanup()
})

function fixture() {
  const made = project()
  scratch.push(made)
  return made
}

describe("the front matter a note opens with (§10)", () => {
  test("is YAML between two rules, one quoted value per field", () => {
    expect(
      frontMatter([
        ["title", "a save"],
        ["saved", "2026-12-06T00:00:00.000Z"],
      ]),
    ).toBe('---\ntitle: "a save"\nsaved: "2026-12-06T00:00:00.000Z"\n---\n\n')
  })
})

describe("a title as a file name (§10)", () => {
  test("keeps the words in lower case, dashes between them", () => {
    expect(slug("Reading a Save!")).toBe("reading-a-save")
    expect(slug("  ...  ")).toBe("note")
  })
})

describe("the blocks a note holds (§10)", () => {
  test("a table becomes a GFM table, a pipe in a cell escaped", () => {
    const [table] = renderParts([
      {
        type: "data-table",
        data: { columns: ["file", "why"], rows: [["b.ts", "the tests | and more"]] },
      },
    ]).split("\n")
    expect(table).toBe("| file | why |")
    expect(
      renderParts([
        {
          type: "data-table",
          data: { columns: ["file", "why"], rows: [["b.ts", "the tests | and more"]] },
        },
      ]),
    ).toBe("| file | why |\n| --- | --- |\n| b.ts | the tests \\| and more |")
  })

  test("a diff becomes a diff fence, under the file and its stat", () => {
    const text = renderParts([
      {
        type: "data-edit",
        data: {
          file: "src/a.ts",
          stat: "+2 −1",
          hunks: [
            { kind: "hunk", text: "@@ -1,2 +1,3 @@" },
            { kind: "add", text: "+const two = 2" },
          ],
        },
      },
    ])
    expect(text).toContain("**src/a.ts** — +2 −1")
    expect(text).toContain("```diff\n@@ -1,2 +1,3 @@\n+const two = 2\n```")
  })

  test("a file becomes a link, a hidden strip the parts it wraps", () => {
    const file: MessagePart = {
      type: "file",
      data: { filename: "walk.html", mediaType: "text/html", url: "pages/walk.html" },
    }
    expect(renderParts([file])).toBe("[walk.html](pages/walk.html)")

    const hidden: MessagePart = {
      type: "data-hidden",
      data: { title: "three calls", promise: "+3", wraps: [file] },
    }
    expect(renderParts([hidden])).toBe("[walk.html](pages/walk.html)")
  })

  test("a tool call is its name, its state and its output in a fence", () => {
    expect(
      renderParts([{ type: "tool-bash", state: "done", output: "one file changed" }]),
    ).toBe("**bash** — done\n\n```text\none file changed\n```")
  })

  test("a code block that holds a fence still writes as it stands", () => {
    const text = renderParts([
      { type: "data-code", data: { lang: "md", lines: ["```js", "one()", "```"] } },
    ])
    expect(text).toBe("````md\n```js\none()\n```\n````")
  })
})

describe("a surface as a note (§10)", () => {
  test("markdown is the note's own text, a canvas its source in a fence", () => {
    const { surface, body } = markdownSurface("# Reading a save\n")
    expect(renderSurface(surface, new TextDecoder().decode(body))).toBe("# Reading a save")

    const canvas: Surface = { ...surface, renderer: "json-render" }
    expect(renderSurface(canvas, '{"root":"a"}')).toBe('```json\n{"root":"a"}\n```')
  })

  test("an html page is a link to the copy beside the note", () => {
    const { surface } = markdownSurface("<h1>walk</h1>")
    const page: Surface = { ...surface, renderer: "html" }
    expect(renderSurface(page, "<h1>walk</h1>", "reading-a-save/index.html")).toBe(
      "[the page](reading-a-save/index.html)",
    )
    expect(renderSurface(page, "<h1>walk</h1>")).toBe("```html\n<h1>walk</h1>\n```")
  })

  test("the published version is copied beside the note", () => {
    const made = fixture()
    const { surface } = markdownSurface("<h1>walk</h1>")
    const published = join(made.paths.pub, surface.id, `v${surface.version}`)
    mkdirSync(published, { recursive: true })
    writeFileSync(join(published, "index.html"), "<h1>walk</h1>")
    const note = join(made.notes, "reading-a-save.md")

    expect(copyPage(surface, made.paths.pub, note)).toBe("reading-a-save/index.html")
    expect(existsSync(join(made.notes, "reading-a-save", "index.html"))).toBe(true)
  })

  test("a version nothing published is not copied, and is no link", () => {
    const made = fixture()
    const { surface } = markdownSurface("<h1>walk</h1>")
    expect(copyPage(surface, made.paths.pub, join(made.notes, "reading-a-save.md"))).toBeUndefined()
  })
})

describe("a message saved as a note (§10)", () => {
  test("the text stays, and every block keeps its place", () => {
    expect(renderParts(tableAndCode())).toBe(
      [
        "Two ways to read it.",
        [
          "| file | why |",
          "| --- | --- |",
          "| a.ts | the entry |",
          "| b.ts | the tests \\| and more |",
        ].join("\n"),
        "```ts\nexport const one = 1\nexport const two = 2\n```",
      ].join("\n\n"),
    )
  })
})

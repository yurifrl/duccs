import { describe, expect, test } from "bun:test"
import { MAX_PAGE_FILE_BYTES } from "@duck/contracts"

import { htmlElementIds, htmlRenderer, validateHtml } from "./core"

const page = (files: Record<string, string>) => files

describe("the html renderer's source check", () => {
  test("accepts a folder with an index.html", () => {
    expect(validateHtml(page({ "index.html": "<!doctype html><p>hi</p>" }))).toEqual([])
  })

  test("refuses a folder with no entry file, naming what it does hold", () => {
    const problems = validateHtml(page({ "page.html": "<p>hi</p>" }))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain("no index.html")
    expect(problems[0]).toContain("page.html")
  })

  test("refuses an empty folder and an empty entry file", () => {
    expect(validateHtml(page({}))[0]).toContain("empty")
    expect(validateHtml(page({ "index.html": "  \n" }))[0]).toContain("empty")
  })

  test("refuses a path that leaves the folder", () => {
    const problems = validateHtml(
      page({ "index.html": "<p>hi</p>", "../secret.txt": "no", "/etc/passwd": "no" }),
    )
    expect(problems).toHaveLength(2)
    expect(problems.join("\n")).toContain("../secret.txt")
  })

  test("refuses a file over the size the contracts pin", () => {
    const big = "x".repeat(MAX_PAGE_FILE_BYTES + 1)
    const problems = validateHtml(page({ "index.html": "<p>hi</p>", "big.js": big }))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain("big.js")
    expect(problems[0]).toContain("1024 KB")
  })

  test("refuses a source that is not a folder of files", () => {
    expect(validateHtml("a site carries no source").at(0)).toContain("not one")
    expect(validateHtml(null)[0]).toContain("not one")
  })
})

describe("the html renderer's element ids", () => {
  test("reads every data-duck-id in the entry file, once each", () => {
    const html = page({
      "index.html":
        '<h1 data-duck-id="hero">Hi</h1><p data-duck-id=\'body\'>x</p><i data-duck-id="hero"></i>' +
        '<script>const s = "data-duck-id=\\"nope\\""</script>',
    })
    expect(htmlElementIds(html)).toEqual(["body", "hero"])
  })

  test("offers no ids for a source it cannot read", () => {
    expect(htmlElementIds(null)).toEqual([])
    expect(htmlElementIds(page({ "notes.txt": "hi" }))).toEqual([])
  })
})

describe("the renderer registration", () => {
  test("serves the html canvas renderer and publishes its prompt", () => {
    expect(htmlRenderer.renderer).toBe("html")
    expect(htmlRenderer.prompt()).toContain("index.html")
  })

  test("takes the next folder whole, refusing one that is not a page", () => {
    expect(htmlRenderer.patch({}, page({ "index.html": "<p>v2</p>" }))).toEqual({
      source: { "index.html": "<p>v2</p>" },
      errors: [],
    })
    expect(htmlRenderer.patch({}, "nope").errors[0]).toContain("not one")
  })
})

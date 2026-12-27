import { expect, test } from "bun:test"
import { CATALOG_COMPONENT_NAMES, CatalogBlockSchema, TextPartSchema } from "@duck/contracts"
import { blockAlternative, blockAlternatives, diffLine } from "./alternatives"
import { VALID_BLOCKS } from "./fixtures"

test("every descriptive alternative produces only text, with no URL, SVG or folded payload", () => {
  for (const name of CATALOG_COMPONENT_NAMES) {
    const block = CatalogBlockSchema.parse(VALID_BLOCKS[name])
    const result = blockAlternative(block)
    if (name === "text" || name === "surface" || name === "hidden") {
      expect(result).toBeUndefined()
      continue
    }
    const { text } = TextPartSchema.parse(result)
    expect(text.trim()).not.toBe("")
    expect(text).not.toMatch(/https?:|<svg|folded away/)
  }
})

test("a fork is two labeled edges, never a path inferred from node order", () => {
  const data = {
    kind: "flow" as const,
    nodes: ["one item", "seen?", "skip", "shelve", "alone"].map((label, id) => ({ id: String(id), label })),
    svg: "secret",
    edges: [
      { from: "0", to: "1" },
      { from: "1", to: "2", label: "yes" },
      { from: "1", to: "3", label: "no" },
      { from: "3", to: "0", label: "next" },
      { from: "0", to: "missing" },
    ],
  }
  const draw = blockAlternatives["data-diagram"]
  expect(draw({ type: "data-diagram", data }).text.split("\n")).toEqual([
    "one item → seen?", "seen? · yes → skip", "seen? · no → shelve", "shelve · next → one item", "• alone",
  ])
  const list = draw({ type: "data-diagram", data: { ...data, edges: [] } }).text
  expect(list).not.toContain("→")
  expect(list).toContain("shelve")
})

test("image descriptions use distinct alt text and captions and omit every payload", () => {
  const image = (alt?: string, caption?: string) => blockAlternatives["data-image"]({
    type: "data-image", data: { kind: "inline-svg", svg: "secret", alt, caption },
  }).text
  expect(image()).toBe("Image · no description supplied")
  expect(image(" map ", "map")).toBe("Image · map")
  expect(image("map", "two exits")).toBe("Image · map\ntwo exits")
})

test("keeps severity, video duration, code notes and diff signs", () => {
  expect(blockAlternative({ type: "data-warning", data: { level: "danger", text: "stop" } })?.text).toContain("DANGER")
  const video = blockAlternative({ type: "data-video", data: {
    provider: "vimeo", title: "demo", duration: 192, url: "secret", poster: "secret",
  } })
  expect(video?.text).toBe("demo · vimeo · 3:12\nPlayback unavailable")
  const code = blockAlternative({ type: "data-code", data: { lines: ["a"], notes: [{ line: 1, text: "start" }] } })
  expect(code?.text).toBe("a\nLine 1 · start")
  expect(diffLine({ kind: "add", text: "abc" })).toBe("+ abc")
  expect(diffLine({ kind: "del", text: "-abc" })).toBe("-abc")
  expect(diffLine({ kind: "hunk", text: "@@ section" })).toBe("@@ section")
})

test("a stacked table keeps row headings and unlabeled cells without empty separators", () => {
  const columns = ["", "Ask twice", "Carry both"]
  const rows = [["Reads per item", "2", "1"], ["Extra memory", "none", "none", "Same cost"]]
  const table = blockAlternatives["data-table"]
  expect(table({ type: "data-table", data: { columns, rows } }).text).toBe(
    "Reads per item\nAsk twice: 2\nCarry both: 1\n\nExtra memory\nAsk twice: none\nCarry both: none\nSame cost",
  )
  expect(table({ type: "data-table", data: { columns, rows: [] } }).text).toBe("Ask twice · Carry both")
})

test("a long table keeps the final record without spreading rows as function arguments", () => {
  const rows = Array.from({ length: 100000 }, (_, i) => [String(i)])
  const part = blockAlternative({ type: "data-table", data: { columns: ["key"], rows } })
  expect(part?.text.endsWith("key: 99999")).toBe(true)
})

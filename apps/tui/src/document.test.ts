import { expect, test } from "bun:test"
import { loadAlternatives } from "@duck/app/runtime"
import type { MessagePart, Surface, SurfaceAlternative } from "@duck/contracts"
import { Document } from "./document"
import { composeViews, type Views } from "./views"

const bundle = await loadAlternatives()
const views = composeViews(bundle)
const surface: Surface = {
  roomId: "room", id: "report", ownerDuckId: "duck", version: 1, title: "Report",
  sourceHash: "one", renderer: "json-render", placement: "tab",
}
const published = new Map([[surface.id, surface]])
const reference: MessagePart = { type: "data-surface", data: { surfaceId: surface.id, version: 1 } }
const image: MessagePart = { type: "data-image", data: { kind: "inline-svg", svg: "private-svg", alt: "map" } }

function message(parts: MessagePart[], width = 80, expanded: string[] = [], handlers: Views = views) {
  const doc = new Document(width, handlers, new Set(expanded), published)
  doc.message({ id: "msg", roomId: surface.roomId, author: "duck", at: 100, parts })
  return doc
}

function content(doc: Document) {
  return doc.rows.map(row => row.text).join("\n")
}

function keyOf(doc: Document, kind: "fold" | "diff") {
  const action = doc.rows.find(row => row.action?.kind === kind)?.action
  if (action?.kind !== kind) throw new Error(`missing ${kind} control`)
  return action.key
}

test("a missing or throwing surface view keeps metadata and discards partial output and errors", () => {
  const broken: SurfaceAlternative = {
    renderer: surface.renderer,
    visit(_, visitor) {
      visitor.leaf("bad", { type: "text", text: "private-partial" })
      throw new Error("private-diagnostic")
    },
  }
  expect(() => composeViews({ ...bundle, surfaces: [broken, broken] })).toThrow(/duplicate/i)
  for (const surfaces of [[], [broken]]) {
    const doc = new Document(80, composeViews({ ...bundle, surfaces }), new Set(), published)
    doc.surface({ surface, source: "private-bytes", elementIds: [] })
    expect(content(doc)).toContain("Report · v1")
    expect(content(doc)).toContain("Surface view unavailable")
    expect(content(doc)).not.toContain("private-")
  }
})

test("one incompatible child preserves its valid siblings in source order", () => {
  const doc = new Document(80, views, new Set(), published)
  const source = {
    root: "group",
    elements: {
      last: { type: "text", props: { text: "second" } },
      bad: { type: "image", props: { kind: "url", url: { private: true } } },
      first: { type: "text", props: { text: "first" } },
      group: { type: "band", props: { tone: "danger", children: ["first", "bad", "last"] } },
      unused: { type: "text", props: { text: "private" } },
    },
  }
  doc.surface({ surface, source, elementIds: Object.keys(source.elements) })
  expect(content(doc)).toMatch(/Warning[\s\S]*first[\s\S]*Element unavailable[\s\S]*second/)
  expect(content(doc)).not.toContain("private")
})

test("a folded canvas block draws its children exactly once and only for the selected version", () => {
  const data = {
    title: "Costs", promise: "compare approaches",
    wraps: [{ type: "text", text: "reads per item" }, reference],
  }
  const source = { root: "cost", elements: { cost: { type: "hidden", props: data } } }
  function draw(expanded: string[], version = 1) {
    const doc = new Document(80, views, new Set(expanded), published)
    doc.surface({ surface: { ...surface, version }, source, elementIds: ["cost"] })
    return doc
  }
  const closed = draw([])
  expect(content(closed)).toContain("compare approaches")
  expect(content(closed)).not.toContain("reads per item")
  expect(closed.rows.some(row => row.action?.kind === "inspect")).toBe(false)
  const key = keyOf(closed, "fold")
  const opened = draw([key])
  expect(content(opened).match(/reads per item/g)).toHaveLength(1)
  expect(opened.rows.filter(row => row.action?.kind === "inspect")).toHaveLength(1)
  expect(content(draw([key], 2))).not.toContain("reads per item")
})

test("tables use actual cell widths, then stack labeled values without dropping rows", () => {
  const table: MessagePart = { type: "data-table", data: {
    columns: ["City", "Score"], rows: [["東京", "12"], ["京都", "23"]],
  } }
  // Two gutter cells, four for the city, two between columns, five for Score.
  const wide = message([table], 13)
  expect(content(wide)).toContain("City  Score")
  expect(content(wide)).toContain("東京  12")
  const narrow = message([table], 12)
  expect(content(narrow)).toContain("City: 東京")
  expect(content(narrow)).toContain("Score: 23")
  for (const row of narrow.rows) expect(Bun.stringWidth(row.text)).toBeLessThanOrEqual(12)
})

test("a local diff disclosure preserves hunk signs and leaves the next edit closed", () => {
  const data = { file: "a.ts", stat: "+1 -1", title: "change", hunks: [
    { kind: "hunk", text: "@@ section" }, { kind: "del", text: "-old" }, { kind: "add", text: "new" },
  ] } satisfies Extract<MessagePart, { type: "data-edit" }>["data"]
  const edit: MessagePart = { type: "data-edit", data }
  const closed = message([edit, edit])
  expect(content(closed)).not.toContain("section")
  const open = message([edit, edit], 80, [keyOf(closed, "diff")])
  expect(content(open).match(/@@ section/g)).toHaveLength(1)
  expect(open.rows.find(row => row.tone === "del")?.text.trim()).toBe("│ -old")
  expect(open.rows.find(row => row.tone === "add")?.text.trim()).toBe("│ + new")
})

test("a successful alternative draws its text once without redispatching the replacement", () => {
  const calls: string[] = []
  const doc = message([image], 80, [], {
    ...views,
    alternative(part) {
      calls.push(part.type)
      return views.alternative(part)
    },
  })
  expect(calls).toEqual(["data-image"])
  expect(content(doc).match(/Image · map/g)).toHaveLength(1)
  expect(content(doc)).not.toContain("private-svg")
})

test("native text bypasses alternatives and a failed or blank alternative gets one unavailable row", () => {
  for (const alternative of [() => undefined, () => ({ type: "text" as const, text: " " }), () => {
    throw new Error("private-error")
  }]) {
    const calls: string[] = []
    const doc = message([image, { type: "text", text: "after" }], 80, [], {
      ...views,
      alternative(part) { calls.push(part.type); return alternative() },
    })
    expect(calls).toEqual(["data-image"])
    expect(content(doc).match(/data-image · view unavailable/g)).toHaveLength(1)
    expect(content(doc)).toContain("after")
    expect(content(doc)).not.toContain("private-")
  }
})

test("a message's references follow it: a path, a duck and a picture's name, never the picture's id", () => {
  const picture = "pic_00000000-0000-4000-8000-000000000001.png"
  const doc = new Document(80, views, new Set(), published)
  doc.message({ id: "msg", roomId: surface.roomId, author: "you", at: 100, parts: [], refs: [
    { kind: "file", id: "/project/notes.md" }, { kind: "duck", id: "syntax" }, { kind: "surface", id: surface.id },
    { kind: "picture", id: picture, name: "garden.png", mediaType: "image/png" },
  ] })
  expect(doc.rows.slice(1).map(row => row.text)).toEqual(["  ↗ /project/notes.md", "  @syntax", "  picture · garden.png"])
})

test("the terminal neutralizes controls in author names, content, alternatives and surface labels", () => {
  const hostile = "x\u001b[2J\u001b]52;c;YWJj\u0007\u009b\r\u202ey"
  const doc = new Document(80, { ...views, alternative: () => ({ type: "text", text: hostile }) },
    new Set(), new Map([[surface.id, { ...surface, title: hostile }]]))
  doc.message({ id: "x", roomId: surface.roomId, author: hostile, at: 0,
    parts: [{ type: "text", text: hostile }, image, reference] })
  for (const { text } of doc.rows) expect(text).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u)
  expect(doc.rows.some(row => row.action?.kind === "inspect")).toBe(true)
})

test("tool status exposes only its public name and state and never delegates to a block view", () => {
  const tools = (["running", "done", "interrupted"] as const).map(state => ({
    type: "tool-review", state, input: { key: "private-key" }, output: "private-result",
  }))
  let calls = 0
  const doc = message(tools, 80, [], { ...views, alternative() { calls++; return undefined } })
  expect(calls).toBe(0)
  for (const { state } of tools) expect(content(doc)).toContain(`review · ${state}`)
  expect(content(doc)).not.toContain("private-")
})

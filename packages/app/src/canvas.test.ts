import { describe, expect, test } from "bun:test"

import {
  CATALOG_COMPONENT_NAMES,
  CATALOG_LAYOUT_NAMES,
  CatalogBlockSchema,
  type CatalogBlock,
  type CatalogComponentName,
  catalogPartType,
  type SurfaceAlternative,
  SurfaceRefBlockSchema,
  type Renderer,
  type Tool,
  type ToolContext,
} from "@duck/contracts"
import { jsonRenderCore } from "@duck/plugin-render-json-render/core"
import { jsonRenderView } from "@duck/plugin-render-json-render/alternatives"
import { openuiView } from "@duck/plugin-render-openui/alternatives"
import { openuiRenderer } from "@duck/plugin-render-openui/core"

import { capabilitiesFor } from "@duck/plugin-capabilities"
import { markdownView } from "@duck/plugin-capabilities/alternatives"
import { fakeCore, type FakeCore } from "@duck/plugin-capabilities/testing"

// Exercise the positional language independently of the schemas that decode it.
const examples: Record<CatalogComponentName, string> = {
  text: 'Text("start")',
  summary: 'Summary("Points", ["one"])',
  table: 'Table(["n"], [["1"]])',
  stats: 'Stats([{"label":"n","value":"1"}])',
  grid: 'Grid("2up", [{"title":"T","detail":"D"}])',
  code: 'Code("go", "main.go", ["package main"])',
  diff: 'Diff("file", "+1", "Change", "why", [{"kind":"add","text":"line"}])',
  warning: 'Warning("warn", "Caution", "read me")',
  image: 'Image({"kind":"url","url":"https://example.org/","alt":"Map"})',
  diagram: 'Diagram("flow", [{"id":"a","label":"A"}], [], "<svg/>")',
  mermaid: 'Mermaid("graph TD;A-->B")',
  slides: 'Slides("deck", 1, 2, "Intro", "Go", "Next")',
  deck: 'Deck("Intro", "1/2", "Which?", ["a","b"])',
  video: 'Video("provider", "title", "poster", 192, "url")',
  source: 'Source("example.org", "/a", "https://example.org/a", "title", "quote")',
  surface: 'Surface("canvas-1", 3)',
  file: 'File("file.txt", "text/plain", "url")',
  hidden: 'Hidden("folded", "later", [{"type":"text","text":"inside"}])',
}

function visitCanvas(view: SurfaceAlternative, source: unknown) {
  const leaves: [string, CatalogBlock][] = []
  const layouts: string[] = []
  const unavailable: string[] = []
  view.visit(source, {
    leaf: (id, part) => leaves.push([id, part]),
    unavailable: (id) => unavailable.push(id),
    layout: (_, name, _props, visit) => {
      layouts.push(name)
      visit()
    },
  })
  return { leaves, layouts, unavailable }
}

test("all catalog leaves survive OpenUI → inline → JSON Render with the same identity and order", () => {
  const names = CATALOG_COMPONENT_NAMES
  const ids = names.map((name) => `block_${name}`)
  const program = [
    'root = Section("Title", [b])', 'b = Band([s], "danger")', 's = Stack([r])',
    'r = Row([cols])', 'cols = Columns([c])', `c = Card([${ids.join(", ")}], "Details")`,
    ...names.map((name, i) => `${ids[i]} = ${examples[name]}`),
    'unused = Text("unreachable")',
  ].join("\n")
  expect(openuiRenderer.validate(program)).toEqual([])
  const result = visitCanvas(openuiView, program)
  expect(result.layouts).toEqual([...CATALOG_LAYOUT_NAMES])
  expect(result.unavailable).toEqual([])
  expect(result.leaves.map(([id]) => id)).toEqual(ids)
  const types: string[] = result.leaves.map(([, part]) => part.type)
  expect(types).toEqual(names.map(catalogPartType))
  const inline = result.leaves.map(([, part]) => CatalogBlockSchema.parse(part))
  const spec = {
    root: "root",
    elements: {
      root: { type: "section", props: { title: "Title", children: ["b"] } },
      b: { type: "band", props: { tone: "danger", children: ["s"] } },
      s: { type: "stack", props: { children: ["r"] } },
      r: { type: "row", props: { children: ["cols"] } },
      cols: { type: "columns", props: { children: ["c"] } },
      c: { type: "card", props: { title: "Details", children: ids } },
      unused: { type: "text", props: { text: "unreachable" } },
      ...Object.fromEntries(inline.map((part, i) => [ids[i], {
        type: names[i], props: part.type === "text" ? { text: part.text } : part.data,
      }])),
    },
  }
  expect(jsonRenderCore.validate(spec)).toEqual([])
  expect(visitCanvas(jsonRenderView, spec)).toEqual(result)
})

test("Markdown remains literal text, even for images and embedded markup", () => {
  const text = "![remote](https://example.org/file)\n<script>neverRun()</script>"
  expect(visitCanvas(markdownView, text).leaves).toEqual([["markdown", { type: "text", text }]])
  expect(visitCanvas(markdownView, { text }).unavailable).toEqual(["markdown"])
})

test("incompatible, missing and recursive children preserve other reachable items", () => {
  const json = visitCanvas(jsonRenderView, {
    root: "top",
    elements: {
      top: { type: "row", props: { children: ["bad", "top", "missing", "ok"] } },
      bad: { type: "image", props: { kind: "url", url: 123 } },
      ok: { type: "text", props: { text: "kept" } },
    },
  })
  expect(json.unavailable).toEqual(["bad", "top", "missing"])
  expect(json.leaves).toEqual([["ok", { type: "text", text: "kept" }]])
  const program = 'root = Section("Title", [bad, ok])\nbad = Text(123)\nok = Text("kept")'
  const lang = visitCanvas(openuiView, program)
  expect(lang.leaves).toEqual(json.leaves)
  expect(lang.unavailable).toHaveLength(1)
  expect(JSON.stringify(lang)).not.toContain("123")
})

/** Both core halves the host loads, reachable the way the capability reaches one (§6). */
const RENDERERS: Renderer[] = [jsonRenderCore, openuiRenderer]

const SPEC = {
  root: "brief",
  elements: {
    brief: { type: "band", props: { tone: "accent", children: ["release"] } },
    release: { type: "section", props: { title: "Release 2.4", children: ["numbers"] } },
    numbers: { type: "stats", props: { items: [{ label: "p99", value: "180 ms" }] } },
  },
}

const PROGRAM = [
  'root = Section("Release 2.4", [numbers])',
  'numbers = Stats([{"label": "p99", "value": "180 ms"}])',
].join("\n")

/** The capability over the two core halves, its config naming one renderer per duck. */
function capability(renderers: Renderer[] = RENDERERS) {
  const canvas = capabilitiesFor(fakeCoreWith(renderers).services).find((entry) => entry.id === "canvas")
  if (!canvas) throw new Error("canvas did not register")
  return canvas
}

function toolOf(name: string, renderers: Renderer[] = RENDERERS): Tool {
  const found = capability(renderers).tools.find((tool) => tool.name === name)
  if (found === undefined) throw new Error(`the canvas capability registers no "${name}"`)
  return found
}

/** One grant of `canvas`, as a duck's spec resolves it against the duck's own config (§3). */
function context(core: FakeCore, renderer: string | null = "json-render"): ToolContext {
  return {
    roomId: "room-1",
    duckId: "dana",
    conversationId: "room-1/dana",
    callId: "call-1",
    config: renderer === null ? undefined : { renderer },
    mounts: {},
    progress: () => {},
    services: core.services,
  }
}

/** The store the fake hands a tool, so a test reads what a call wrote (§6). */
function store(core: FakeCore) {
  return core.services.surfaces
}

/** Runs the pipeline's step 4 the way the engine does: the drafts a call wrote become versions. */
async function promote(ctx: ToolContext): Promise<void> {
  await ctx.services.surfaces.promote(ctx.conversationId)
}

describe("canvas_create", () => {
  test("writes version 1 and parts the surface at it, for json-render", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core)
    const result = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: SPEC },
      ctx,
    )

    expect(result.output).toContain("v1")
    expect(result.output).toContain("brief, release, numbers")
    expect(result.part).toEqual({
      type: "data-surface",
      data: { surfaceId: expect.any(String), version: 1 },
    })

    const [held] = await store(core).list(ctx.roomId)
    if (held === undefined) throw new Error("the call wrote no surface")
    expect(held.surface.renderer).toBe("json-render")
    expect(held.surface.placement).toBe("tab")
    expect(held.surface.ownerDuckId).toBe("dana")
    expect(held.surface.version).toBe(1)
    expect(held.source).toEqual(SPEC)
  })

  test("writes version 1 for openui, in the language its config names", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core, "openui")
    const result = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: PROGRAM },
      ctx,
    )

    expect(result.output).toContain("v1")
    const [held] = await store(core).list(ctx.roomId)
    if (held === undefined) throw new Error("the call wrote no surface")
    expect(held.surface.renderer).toBe("openui")
    expect(held.source).toBe(PROGRAM)
  })

  test("refuses a source its own renderer rejects, and writes no version", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core)
    const result = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: { root: "brief", elements: {} } },
      ctx,
    )

    expect(result.output).toContain("nothing was written")
    expect(result.part).toBeUndefined()
    expect(await store(core).list(ctx.roomId)).toEqual([])
  })

  test("refuses when no renderer answers for the config's renderer", async () => {
    const core = fakeCoreWith([])
    const ctx = context(core)
    const result = await toolOf("canvas_create", []).execute(
      { title: "Release 2.4", source: SPEC },
      ctx,
    )

    expect(result.output).toContain('no plugin answers for the "json-render" canvas renderer')
    expect(await store(core).list(ctx.roomId)).toEqual([])
  })

  test("refuses when the grant carries no config at all", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core, null)
    const result = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: SPEC },
      ctx,
    )

    expect(result.output).toContain("names no renderer")
  })
})

describe("canvas_patch", () => {
  test("applies one edit and parts the next version, which promotion publishes", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core)
    const created = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: SPEC },
      ctx,
    )
    const { surfaceId } = partOf(created)

    const result = await toolOf("canvas_patch").execute(
      {
        surfaceId,
        patch: [
          {
            op: "replace",
            path: "/elements/numbers/props/items",
            value: [{ label: "p99", value: "120 ms" }],
          },
        ],
      },
      ctx,
    )

    // The draft is not a version yet: the pipeline promotes it with the call's result (§6).
    expect(result.output).toContain("v2")
    expect(result.part).toEqual({ type: "data-surface", data: { surfaceId, version: 2 } })
    expect(await store(core).versions(surfaceId)).toHaveLength(1)

    await promote(ctx)
    const versions = await store(core).versions(surfaceId)
    expect(versions.map((surface) => surface.version)).toEqual([1, 2])

    const read = await toolOf("canvas_read").execute({ surfaceId }, ctx)
    expect(read.output).toContain("120 ms")
    expect(read.output).toContain("element ids: brief, release, numbers")
  })

  test("refuses a patch its renderer rejects, and leaves the canvas on its version", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core)
    const created = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: SPEC },
      ctx,
    )
    const { surfaceId } = partOf(created)

    const result = await toolOf("canvas_patch").execute(
      {
        surfaceId,
        patch: [{ op: "replace", path: "/elements/release/props/children", value: ["ghost"] }],
      },
      ctx,
    )

    expect(result.output).toContain("nothing was written")
    expect(result.output).toContain('"ghost"')
    expect(result.part).toBeUndefined()
    await promote(ctx)
    expect(await store(core).versions(surfaceId)).toHaveLength(1)
  })

  test("refuses an operation its renderer cannot apply", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core)
    const created = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: SPEC },
      ctx,
    )

    const result = await toolOf("canvas_patch").execute(
      { surfaceId: partOf(created).surfaceId, patch: [{ op: "move", path: "/elements/brief" }] },
      ctx,
    )
    expect(result.output).toContain("is not an edit")
  })

  test("patches an openui program by name, keeping the statements it does not mention", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core, "openui")
    const created = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: PROGRAM },
      ctx,
    )
    const { surfaceId } = partOf(created)

    const result = await toolOf("canvas_patch").execute(
      { surfaceId, patch: `numbers = Stats([{"label": "p99", "value": "120 ms"}, {"label": "cache", "value": "hit"}])` },
      ctx,
    )

    expect(result.output).toContain("v2")
    await promote(ctx)
    const read = await toolOf("canvas_read").execute({ surfaceId }, ctx)
    expect(read.output).toContain("cache")
    // The statement the patch did not name is still the one the duck wrote.
    // The source is written as JSON, so its own quotes arrive escaped.
    expect(read.output).toContain('root = Section(\\"Release 2.4\\", [numbers])')
  })

  test("refuses a surface another duck owns", async () => {
    const core = fakeCoreWith(RENDERERS)
    const created = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: SPEC },
      context(core),
    )

    const result = await toolOf("canvas_patch").execute(
      {
        surfaceId: partOf(created).surfaceId,
        patch: [{ op: "replace", path: "/elements/release/props/title", value: "x" }],
      },
      { ...context(core), duckId: "other" },
    )
    expect(result.output).toContain("not this duck's to edit")
  })
})

describe("canvas_read", () => {
  test("reads a version the duck replaced, so it can see what it was", async () => {
    const core = fakeCoreWith(RENDERERS)
    const ctx = context(core)
    const created = await toolOf("canvas_create").execute(
      { title: "Release 2.4", source: SPEC },
      ctx,
    )
    const { surfaceId } = partOf(created)

    await toolOf("canvas_patch").execute(
      {
        surfaceId,
        patch: [{ op: "replace", path: "/elements/release/props/title", value: "Release 2.5" }],
      },
      ctx,
    )
    await promote(ctx)

    const old = await toolOf("canvas_read").execute({ surfaceId, version: 1 }, ctx)
    expect(old.output).toContain("Release 2.4")
    const now = await toolOf("canvas_read").execute({ surfaceId }, ctx)
    expect(now.output).toContain("Release 2.5")
    expect(now.output).toContain("v2")
  })

  test("says so when there is nothing to read", async () => {
    const core = fakeCoreWith(RENDERERS)
    const result = await toolOf("canvas_read").execute(
      { surfaceId: "nobody" },
      context(core),
    )
    expect(result.output).toContain('there is no surface "nobody"')
  })
})

// --- helpers -------------------------------------------------------------------

/** The fake core with the renderer halves the host would have loaded (§6). */
function fakeCoreWith(renderers: Renderer[]) {
  return fakeCore([], { renderers })
}

/** The surface and version a create answered, from the part it wrote (§6). */
function partOf(result: { part?: unknown }): { surfaceId: string; version: number } {
  return SurfaceRefBlockSchema.parse(result.part).data
}

test("each renderer retains its own configured name and an explicit title wins", async () => {
  const titles = { "json-render": "exercise", openui: "walkthrough" }
  const core = fakeCoreWith(RENDERERS)
  const cases = [
    { renderer: "json-render", source: SPEC, expected: "exercise", title: undefined },
    { renderer: "openui", source: PROGRAM, expected: "walkthrough", title: undefined },
    { renderer: "json-render", source: SPEC, expected: "mine", title: "mine" },
  ]
  await Promise.all(cases.map(async ({ renderer, source, expected, title }) => {
    const config = capability().configSchema.parse({ renderer, titles })
    expect(config).toEqual({ renderer, titles })
    const result = await toolOf("canvas_create").execute({ source, title }, { ...context(core), capabilityId: "canvas", config })
    const written = await store(core).read(partOf(result).surfaceId)
    expect(result.output).toContain('"' + expected + '"')
    expect(written?.surface).toMatchObject({ title: expected, producerId: "canvas", titleOrigin: title ? "explicit" : "grant" })
  }))
})

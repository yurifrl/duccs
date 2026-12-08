import { describe, expect, test } from "bun:test"

import { CATALOG_DRAWABLE_NAMES, isCatalogLayout, tabTypeOf } from "@duck/contracts"

import { elementIds, jsonRenderCore } from "./core"
import { CANVAS_SPEC } from "./fixtures"
import register from "./index"
import { JSON_RENDER_PROMPT } from "./prompt"

/** The one line a source is refused with, when it is refused. */
function refusal(source: unknown): string {
  const lines = jsonRenderCore.validate(source)
  expect(lines.length).toBeGreaterThan(0)
  return lines.join("\n")
}

describe("the source a canvas holds", () => {
  test("a canvas the catalog describes is accepted with no complaints", () => {
    expect(jsonRenderCore.validate(CANVAS_SPEC)).toEqual([])
  })

  test("every layout container the catalog declares is drawable", () => {
    const layouts = CATALOG_DRAWABLE_NAMES.filter((name) => isCatalogLayout(name))
    expect(layouts.length).toBe(6)
    for (const layout of layouts) {
      expect(jsonRenderCore.components).toContain(layout)
    }
  })

  test("a component the catalog does not have is refused by name", () => {
    const refused = refusal({
      root: "brief",
      elements: { brief: { type: "chart", props: {} } },
    })
    expect(refused).toContain("chart")
  })

  test("props that are not the component's are refused at their path", () => {
    const refused = refusal({
      root: "brief",
      elements: { brief: { type: "summary", props: { title: "Release" } } },
    })
    expect(refused).toContain("/elements/brief/props")
  })

  test("a child key that names no element is refused", () => {
    const refused = refusal({
      root: "brief",
      elements: { brief: { type: "stack", props: { children: ["ghost"] } } },
    })
    expect(refused).toContain("ghost")
  })

  test("an element no container reaches is allowed: a canvas grows one patch at a time", () => {
    const grown = {
      ...CANVAS_SPEC,
      elements: {
        ...CANVAS_SPEC.elements,
        aside: { type: "text", props: { text: "not drawn yet" } },
      },
    }
    expect(jsonRenderCore.validate(grown)).toEqual([])
  })

  test("an element two containers draw is refused, so the tree stays a tree", () => {
    const refused = refusal({
      root: "brief",
      elements: {
        brief: { type: "stack", props: { children: ["left", "right"] } },
        left: { type: "stack", props: { children: ["shared"] } },
        right: { type: "stack", props: { children: ["shared"] } },
        shared: { type: "text", props: { text: "twice" } },
      },
    })
    expect(refused).toContain("already drawn by")
  })

  test("a root another container draws is refused, so the root draws once", () => {
    const refused = refusal({
      root: "brief",
      elements: {
        brief: { type: "stack", props: { children: ["inner"] } },
        inner: { type: "card", props: { title: "inner", children: ["brief"] } },
      },
    })
    expect(refused).toContain("already drawn by")
  })

  test("a root that is not in the element map is refused", () => {
    expect(refusal({ root: "nowhere", elements: {} })).toContain("nowhere")
  })

  test("a source that is not a structure at all is refused rather than drawn", () => {
    expect(refusal("<!doctype html>")).toContain("expected")
    expect(refusal(null)).toContain("expected")
  })
})

describe("elementIds", () => {
  test("lists every element the source declares, root included", () => {
    expect(elementIds(CANVAS_SPEC).sort()).toEqual(["brief", "numbers", "pair", "release", "snippet"])
  })

  test("answers nothing for a source it cannot read, so no comment names a ghost", () => {
    expect(elementIds({ root: "x", elements: {} })).toEqual([])
    expect(elementIds("not a canvas")).toEqual([])
  })
})

describe("the registration", () => {
  const registers = register()

  test("registers the json-render core half", () => {
    expect(registers.renderers?.map((renderer) => renderer.id)).toEqual(["render-json-render"])
    expect(jsonRenderCore.renderer).toBe("json-render")
  })

  test("declares the whole catalog, so a duck cannot draw what the app cannot", () => {
    expect([...jsonRenderCore.components].sort()).toEqual([...CATALOG_DRAWABLE_NAMES].sort())
  })

  test("claims the tab type the canvas map names for its renderer", () => {
    expect(registers.tabTypes).toEqual([
      { id: tabTypeOf("json-render"), title: "json-render canvas", renderer: "json-render" },
    ])
  })
})

describe("the prompt", () => {
  test("names every drawable type the renderer accepts", () => {
    for (const name of CATALOG_DRAWABLE_NAMES) {
      expect(JSON_RENDER_PROMPT).toContain(`\n${name} (`)
    }
  })

  test("shows one worked example, with a figure beside code in two columns", () => {
    expect(JSON_RENDER_PROMPT).toContain('"type":"columns"')
    expect(JSON_RENDER_PROMPT).toContain('"type":"stats"')
    expect(JSON_RENDER_PROMPT).toContain('"type":"code"')
    expect(JSON_RENDER_PROMPT).toContain('"type":"band"')
  })

  test("says how an edit is written: an array of JSON Patch operations", () => {
    expect(JSON_RENDER_PROMPT).toContain('"op":"replace"')
    expect(JSON_RENDER_PROMPT).toContain("array")
  })
})

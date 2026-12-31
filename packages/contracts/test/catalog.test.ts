import { describe, expect, test } from "bun:test"

import {
  CATALOG_COMPONENT_DESCRIPTIONS,
  CATALOG_COMPONENT_NAMES,
  CATALOG_DRAWABLE_NAMES,
  CATALOG_LAYOUT_NAMES,
  CATALOG_PART_TYPES,
  CATALOG_PROPS_SCHEMAS,
  type CatalogBlock,
  CatalogBlockSchema,
  CodePropsSchema,
  ColumnsPropsSchema,
  catalogPart,
  catalogPartType,
  DiffPropsSchema,
  isCatalogLayout,
  SectionPropsSchema,
} from "../src/catalog"

describe("catalog", () => {
  test("has a props schema for every component", () => {
    for (const name of CATALOG_COMPONENT_NAMES) {
      expect(CATALOG_PROPS_SCHEMAS[name]).toBeDefined()
    }
  })

  test("parses a code block with notes", () => {
    const block: CatalogBlock = {
      type: "data-code",
      data: {
        lang: "ts",
        file: "src/a.ts",
        lines: ["const x = 1"],
        notes: [{ line: 1, text: "declares x" }],
      },
    }
    expect(CatalogBlockSchema.parse(block)).toEqual(block)
  })

  test("decodes the correct wire shape and refuses invalid props without coercion", () => {
    expect(catalogPart("text", { text: "flat", type: "data-image" })).toEqual({ type: "text", text: "flat" })
    const file = { filename: "a.md", mediaType: "text/markdown", url: "local" }
    expect(catalogPart("file", file)).toEqual({ type: "file", data: file })
    const edit = { file: "main.ts", stat: "+1", hunks: [] }
    expect(catalogPart("diff", edit)).toEqual({ type: "data-edit", data: edit })
    expect(() => catalogPart("text", { text: 0 })).toThrow()
    expect(() => catalogPart("diff", { file: "main.ts" })).toThrow()
  })

  test("names the part type each component leaves as (§6)", () => {
    expect(catalogPartType("text")).toBe("text")
    expect(catalogPartType("diff")).toBe("data-edit")
    expect(catalogPartType("file")).toBe("file")
    expect(catalogPartType("hidden")).toBe("data-hidden")
  })

  test("the text component is a block of its own (§6)", () => {
    const block = { type: "text" as const, text: "nudge, never answer" }
    expect(CatalogBlockSchema.parse(block)).toEqual(block)
  })

  test("parses an edit card", () => {
    const block: CatalogBlock = {
      type: "data-edit",
      data: {
        file: "src/a.ts",
        stat: "1 file changed",
        hunks: [{ kind: "add", text: "+x" }],
      },
    }
    expect(CatalogBlockSchema.parse(block)).toEqual(block)
  })

  test("has a part type for every component", () => {
    expect(Object.keys(CATALOG_PART_TYPES).sort()).toEqual([...CATALOG_COMPONENT_NAMES].sort())
  })

  test("rejects an unknown block type", () => {
    expect(() => CatalogBlockSchema.parse({ type: "data-nope", data: {} })).toThrow()
  })

  test("rejects a code note on a zero line", () => {
    expect(() => CodePropsSchema.parse({ lines: ["x"], notes: [{ line: 0, text: "y" }] })).toThrow()
  })

  test("requires a diff stat", () => {
    expect(() => DiffPropsSchema.parse({ file: "a", hunks: [] })).toThrow()
  })
})

describe("layouts", () => {
  test("every drawable type has a props schema and a one-line description (§6)", () => {
    for (const name of CATALOG_DRAWABLE_NAMES) {
      expect(CATALOG_PROPS_SCHEMAS[name]).toBeDefined()
      expect(CATALOG_COMPONENT_DESCRIPTIONS[name].length).toBeGreaterThan(0)
    }
  })

  test("a container names its children by id, never inline (§6)", () => {
    const section = { title: "Latency", children: ["a", "b"] }
    expect(SectionPropsSchema.parse(section)).toEqual(section)
    expect(() => SectionPropsSchema.parse({ title: "Latency" })).toThrow()
  })

  test("a column's weight must be positive, since it is a share of the width (§6)", () => {
    expect(ColumnsPropsSchema.parse({ weights: [1, 2], children: ["a", "b"] }).weights).toEqual([
      1, 2,
    ])
    expect(() => ColumnsPropsSchema.parse({ weights: [0], children: ["a"] })).toThrow()
  })

  test("a container is drawn by a canvas and never leaves as a message part (§6)", () => {
    expect(isCatalogLayout("section")).toBe(true)
    expect(isCatalogLayout("code")).toBe(false)
    expect(Object.keys(CATALOG_PART_TYPES)).not.toContain(CATALOG_LAYOUT_NAMES[0])
    expect(() =>
      CatalogBlockSchema.parse({ type: "data-section", data: { children: [] } }),
    ).toThrow()
  })
})

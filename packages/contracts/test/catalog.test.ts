import { describe, expect, test } from "bun:test"

import {
  CATALOG_COMPONENT_NAMES,
  CATALOG_PROPS_SCHEMAS,
  CatalogBlockSchema,
  CodePropsSchema,
  DiffPropsSchema,
  type CatalogBlock,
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

  test("rejects an unknown block type", () => {
    expect(() => CatalogBlockSchema.parse({ type: "data-nope", data: {} })).toThrow()
  })

  test("rejects a code note on a zero line", () => {
    expect(() =>
      CodePropsSchema.parse({ lines: ["x"], notes: [{ line: 0, text: "y" }] }),
    ).toThrow()
  })

  test("requires a diff stat", () => {
    expect(() => DiffPropsSchema.parse({ file: "a", hunks: [] })).toThrow()
  })
})

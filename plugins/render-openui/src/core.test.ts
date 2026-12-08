import { describe, expect, test } from "bun:test"
import { PluginManifestSchema, type CoreServices } from "@duck/contracts"

import { elementIds, openuiRenderer, patchInput, sourceSchema } from "./core"
import register from "./index"
import { CONTAINER, DRAWN, ROOT_STATEMENT, catalogName, elementName } from "./library"
import manifest from "../plugin.json"

/**
 * A canvas with two columns, a card in each and a band below: the composition
 * the prompt teaches, so a parsed program proves the containers and their
 * settings are all reachable from one statement list.
 */
const PROGRAM = [
  `root = ${CONTAINER}("Latency", [split, check])`,
  "split = Columns([median, tail], [2, 1])",
  'median = Card([p50], "p50", "the middle request")',
  'tail = Card([p99], "p99", "the slow ones")',
  'p50 = Stats([{"label": "p50", "value": "38 ms"}])',
  'p99 = Stats([{"label": "p99", "value": "412 ms"}])',
  'check = Band([note], "accent")',
  'note = Text("the tail is where to look")',
].join("\n")

/** A host that registers nothing else; the renderer half needs no service. */
const services = {} as unknown as CoreServices

describe("the plugin", () => {
  test("declares a manifest the host accepts", () => {
    expect(PluginManifestSchema.safeParse(manifest).success).toBe(true)
  })

  test("registers one renderer and the tab type that draws with it", () => {
    const registered = register(services)
    expect(registered.renderers?.map((renderer) => renderer.id)).toEqual(["render-openui"])
    expect(registered.tabTypes).toEqual([
      { id: "canvas.openui", title: "OpenUI canvas", renderer: "openui" },
    ])
  })

  test("draws every drawable type, under one element name each", () => {
    expect(openuiRenderer.components).toEqual([...DRAWN])
    const named = DRAWN.map(elementName)
    expect(new Set(named).size).toBe(named.length)
    for (const name of DRAWN) expect(catalogName(elementName(name))).toBe(name)
  })
})

describe("the prompt", () => {
  test("teaches the container, the root statement and the containers a program composes with", () => {
    const written = openuiRenderer.prompt()
    expect(written).toContain(ROOT_STATEMENT)
    expect(written).toContain(CONTAINER)
    expect(written).toContain("Columns")
    expect(written).toContain("Card")
  })
})

describe("the source schema", () => {
  test("accepts the program a duck wrote", () => {
    expect(sourceSchema.safeParse(PROGRAM).success).toBe(true)
  })

  test("refuses a source that is not a program", () => {
    expect(sourceSchema.safeParse(42).success).toBe(false)
  })
})

describe("validating a program", () => {
  test("accepts a program composing columns, a card and a band", () => {
    expect(openuiRenderer.validate(PROGRAM)).toEqual([])
  })

  test("names the unknown element and the statement it sits in", () => {
    const errors = openuiRenderer.validate('root = Section("T", [chart])\nchart = Bogus([])')
    expect(errors.join("\n")).toContain("Bogus")
    expect(errors.join("\n")).toContain("chart")
  })

  test("refuses a program with no root statement", () => {
    expect(openuiRenderer.validate(`note = Text("T")`).join("\n")).toContain("root")
  })

  test("refuses a root that is not the container", () => {
    const errors = openuiRenderer.validate('root = Text("T")')
    expect(errors.join("\n")).toContain(CONTAINER)
  })

  test("reports a missing required argument against its argument path", () => {
    const errors = openuiRenderer.validate('root = Section([note])\nnote = Text("T")')
    expect(errors.length).toBeGreaterThan(0)
  })

  test("reports a source that is not a program instead of throwing", () => {
    expect(openuiRenderer.validate(undefined).join("\n")).toContain("OpenUI Lang text")
  })
})

describe("patching a program", () => {
  test("re-emits one statement inside a column, and keeps the rest", () => {
    const patch = 'p50 = Stats([{"label": "p50", "value": "41 ms"}])'
    const patched = openuiRenderer.patch(PROGRAM, patch)

    expect(patched.errors).toEqual([])
    const merged = String(patched.source)
    expect(merged).toContain("41 ms")
    expect(merged).not.toContain("38 ms")
    // Everything the patch does not name is kept as written, band included.
    expect(merged).toContain('tail = Card([p99], "p99", "the slow ones")')
    expect(merged).toContain('check = Band([note], "accent")')
    expect(elementIds(merged)).toEqual(elementIds(PROGRAM))
    expect(openuiRenderer.validate(merged)).toEqual([])
  })

  test("refuses a patch that would leave the program unreadable, and keeps the source", () => {
    const patched = openuiRenderer.patch(PROGRAM, "median = Card(")
    expect(patched.source).toBeUndefined()
    expect(patched.errors.length).toBeGreaterThan(0)
  })

  test("refuses a patch that is not statements", () => {
    expect(openuiRenderer.patch(PROGRAM, 42).errors.join("\n")).toContain("OpenUI Lang statements")
    expect(openuiRenderer.patch(undefined, "note = Text(\"T\")").errors.join("\n")).toContain(
      "OpenUI Lang text",
    )
    expect(patchInput.safeParse({ patch: "x = Text(\"T\")" }).success).toBe(false)
  })
})

describe("element ids", () => {
  test("names every statement, in the order it is written", () => {
    expect(elementIds(PROGRAM)).toEqual([
      "root",
      "split",
      "median",
      "tail",
      "p50",
      "p99",
      "check",
      "note",
    ])
  })

  test("reads past comments and a statement cut mid-string", () => {
    const program = ['root = Section("T", [])', "# p50 = Stats([])", 'note = Text("half'].join("\n")
    expect(elementIds(program)).toEqual(["root", "note"])
  })

  test("says nothing about a source that is not a program", () => {
    expect(elementIds(undefined)).toEqual([])
    expect(elementIds(42)).toEqual([])
  })
})

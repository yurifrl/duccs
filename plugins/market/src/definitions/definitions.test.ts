import { afterEach, describe, expect, test } from "bun:test"
import { join } from "node:path"

import { DuckSpecSchema } from "@duck/contracts"

import { fixtures } from "../testing"
import { createFolderSource } from "./folder-source"
import { DEFINITION_GLOB, readDefinition } from "./reader"

const made = fixtures()
afterEach(() => made.cleanup())

const SHIPPED = join(import.meta.dir, "..", "..", "definitions")

describe("a definition file (§9)", () => {
  test("a duck needs a name and its instructions, and takes a default for the rest", () => {
    const dir = made.folder({ "tester.yaml": "name: Tester\ninstructions: Find the edge.\n" })

    const definition = readDefinition(join(dir, "tester.yaml"))

    expect(definition.entry).toMatchObject({ id: "tester", kind: "duck", name: "Tester" })
    expect(definition.installs).toBe("tester")
  })

  test("a capability is its id alone, or its id with a config", async () => {
    const dir = made.folder({
      "painter.yaml": [
        "name: Painter",
        "instructions: Draw it.",
        "capabilities:",
        "  - blocks",
        "  - id: canvas",
        "    config:",
        "      renderer: openui",
        "",
      ].join("\n"),
    })
    const { host, savedDucks } = made.host()

    await readDefinition(join(dir, "painter.yaml")).install(host)

    expect(savedDucks[0]?.capabilities).toEqual([
      { id: "blocks", config: {} },
      { id: "canvas", config: { renderer: "openui" } },
    ])
    expect(savedDucks[0]?.origin).toBe("installed")
  })

  test("a file says what is wrong with it: a field it may not have, a kind nobody reads", () => {
    const dir = made.folder({
      "typo.yaml": "name: Typo\ninstructions: x\ninstuctions: y\n",
      "other.yaml": "kind: spaceship\nname: Other\n",
    })

    expect(() => readDefinition(join(dir, "typo.yaml"))).toThrow("instuctions")
    expect(() => readDefinition(join(dir, "other.yaml"))).toThrow('"spaceship"')
  })

  test("a file says whether it is added on first start; one that says nothing waits to be added", () => {
    const dir = made.folder({
      "starter.yaml": "addOnFirstStart: true\nname: Starter\ninstructions: x\n",
      "later.yaml": "name: Later\ninstructions: x\n",
      "wrong.yaml": "addOnFirstStart: yes please\nname: Wrong\ninstructions: x\n",
    })
    const { host } = made.host()
    const source = createFolderSource({ id: "folders", folders: () => [dir], host, report: () => {} })

    expect(source.addedOnFirstStart()).toEqual(["starter"])
    expect(() => readDefinition(join(dir, "wrong.yaml"))).toThrow("addOnFirstStart")
  })

  test("every definition this build ships reads, and is a whole duck", () => {
    const files = [...new Bun.Glob(DEFINITION_GLOB).scanSync({ cwd: SHIPPED })]
    expect(files.length).toBeGreaterThanOrEqual(7)
    for (const file of files) {
      const definition = readDefinition(join(SHIPPED, file))
      expect(definition.entry.description.length).toBeGreaterThan(0)
    }
  })
})

describe("a marketplace that is a set of folders (§9)", () => {
  test("lists every file, installs the one a row names, and a person's file wins", async () => {
    const own = made.folder({ "critic.yaml": "name: My Critic\ninstructions: Mine.\n" })
    const other = made.folder({
      "critic.yaml": "name: Their Critic\ninstructions: Theirs.\n",
      "nested/tracer.yml": "name: Tracer\ninstructions: Trace.\n",
      "broken.yaml": "name: [unclosed\n",
    })
    const { host, savedDucks } = made.host()
    const said: string[] = []
    const source = createFolderSource({
      id: "folders",
      folders: () => [own, other, join(other, "not-there")],
      host,
      report: (message) => said.push(message),
    })

    const rows = await source.list()
    expect(rows.map((row) => `${row.id}:${row.name}`).sort()).toEqual([
      "critic:My Critic",
      "tracer:Tracer",
    ])
    expect(said.join("\n")).toContain("broken.yaml")

    const report = await source.install({ entryId: "tracer" })
    expect(report).toMatchObject({ ok: true, kind: "duck", name: "Tracer", entryId: "tracer" })
    expect(DuckSpecSchema.parse(savedDucks[0]).id).toBe("tracer")
    expect(await source.list({ kind: "skill" })).toEqual([])
  })

  test("looking at a duck here carries the whole document it would add", async () => {
    const folder = made.folder({ "tracer.yml": "name: Tracer\ninstructions: Trace.\n" })
    const { host } = made.host()
    const source = createFolderSource({ id: "folders", folders: () => [folder], host })

    const inspection = await source.inspect({ entryId: "tracer" })

    expect(inspection.kind).toBe("duck")
    expect(inspection.spec?.id).toBe("tracer")
    expect(inspection.spec?.instructions).toBe("Trace.")
  })
})

test("the four bundled page names install on the producing grant", async () => {
  const cases = [
    ["canvas", "canvas", "walkthrough"], ["cpp-tutor", "canvas", "exercise"],
    ["explainer", "markdown", "notes"], ["html", "html", "sketch"],
  ] as const
  await Promise.all(cases.map(async ([id, producer, title]) => {
    const { host, savedDucks } = made.host()
    await readDefinition(join(SHIPPED, "ducks", id + ".yaml")).install(host)
    const saved = savedDucks[0]
    expect(saved.tabs.names).toEqual({})
    const expected = producer === "canvas"
      ? { renderer: "json-render", titles: { "json-render": title } }
      : { pageTitle: title }
    expect(saved.capabilities.find((grant) => grant.id === producer)?.config).toEqual(expected)
    const key = producer === "canvas" ? "canvas.json-render" : producer
    const legacy = made.folder({ "legacy.yaml": [
      "name: Previous", "instructions: Show a page.", "capabilities:", "  - " + producer,
      "tabs:", "  names:", "    " + key + ": " + title, "",
    ].join("\n") })
    await readDefinition(join(legacy, "legacy.yaml")).install(host)
    expect(savedDucks[1]?.tabs.names[key]).toBe(title)
  }))
})

import { describe, expect, test } from "bun:test"
import { z } from "zod"

import { type Capability, type DuckSpec, TabSchema, updatedPage } from "@duck/contracts"
import { openDocumentStore } from "../storage/documents"
import { duckSpec, scriptedEngine } from "../testing"
import { grantDocument, grantsFor, normalizedSpec, validateConfig } from "./grants"
import { openDuckRegistry } from "./registry"

function pageCapability(id: string): Capability {
  return {
    id, description: "Pages", tools: [], promptSection: "", replay: "real",
    configSchema: z.object({ pageTitle: z.string().optional(), limit: z.number().positive().optional() }),
    pageTitles: [{ type: "html", path: ["pageTitle"] }],
  }
}

function setup() {
  const documents = openDocumentStore({ engine: scriptedEngine() })
  const capabilities: Record<string, Capability> = { html: pageCapability("html") }
  const registry = openDuckRegistry({ documents, capabilities })
  const spec = duckSpec({
    id: "art",
    capabilities: [{ id: "html", config: { opaque: [2] } }],
    tabs: { names: { html: " sketch ", unknown: "keep" } },
  })
  return { documents, capabilities, registry, spec }
}

describe("module-owned settings", () => {
  test("a read migrates once, writes nothing and keeps names until an explicit save", async () => {
    const { documents, capabilities, registry, spec } = setup()
    const [doc] = await documents.write([{ kind: "duck-spec", id: spec.id, body: spec }])
    const expected = { ...spec, capabilities: [{ id: "html", config: { pageTitle: "sketch", opaque: [2] } }] }
    expect(grantDocument(doc, capabilities).body).toEqual(expected)
    expect(await registry.get(spec.id)).toEqual(expected)
    expect(await registry.list()).toEqual([expected])
    expect(grantsFor(spec, { capabilities })[0].config).toEqual(expected.capabilities[0].config)
    expect(normalizedSpec(expected, capabilities)).toEqual(expected)
    expect(await documents.read("duck-spec", spec.id)).toEqual(doc)
    const saved = await registry.save(expected, 1)
    expect(saved.spec.tabs.names).toEqual({ unknown: "keep" })
    expect(saved.spec.capabilities).toEqual(expected.capabilities)
    expect(await registry.version(spec.id, 2)).toEqual(saved.spec)
    const reset = await registry.save({ ...saved.spec, capabilities: spec.capabilities }, 2)
    expect(reset.spec.capabilities).toEqual(spec.capabilities)
  })

  test("the same shipped page title in a legacy tab adopts the original ID once", async () => {
    const { documents, capabilities, spec } = setup()
    const legacy = {
      ...spec, origin: "installed" as const,
      tabs: { names: { html: "sketch" } },
      capabilities: [{ id: "html", config: {} }],
    }
    await openDuckRegistry({ documents }).save(legacy)
    const current = {
      ...legacy, tabs: { names: {} },
      capabilities: [{ id: "html", config: { pageTitle: "sketch" } }],
    }
    const registry = openDuckRegistry({ documents, capabilities, bundledDucks: [current] })
    await registry.installBundled()
    await registry.installBundled()
    expect(await registry.list()).toEqual([{ ...current, bundled: true }])
    expect(await registry.versions(spec.id)).toEqual([1, 2])
  })

  test("unavailable and ambiguous producers never steal a name, conflicts keep both values", () => {
    const { capabilities, spec } = setup()
    const both = { ...spec, capabilities: [...spec.capabilities, { id: "website", config: {} }] }
    expect(normalizedSpec(both, capabilities, true)).toEqual(both)
    capabilities.website = pageCapability("website")
    expect(normalizedSpec(both, capabilities, true)).toEqual(both)
    const conflict = { ...spec, capabilities: [{ id: "html", config: { pageTitle: "chosen" } }] }
    expect(normalizedSpec(conflict, capabilities, true)).toEqual(conflict)
    expect(normalizedSpec(spec, {}, true)).toEqual(spec)
    expect(normalizedSpec(spec, capabilities, true).tabs.names).toEqual({ unknown: "keep" })
  })

  test("new invalid settings fail without a partial save and untouched legacy fields survive", async () => {
    const { registry, spec, capabilities } = setup()
    const invalid = { ...spec, capabilities: [{ id: "html", config: { limit: -1 } }] }
    await expect(registry.save(invalid)).rejects.toThrow("html.limit")
    expect(await registry.versions(spec.id)).toEqual([])
    expect(() => validateConfig(capabilities.html, { limit: -1, pageTitle: "x" }, { limit: -1 })).not.toThrow()
    expect(() => validateConfig(capabilities.html, { limit: -2 }, { limit: -1 })).toThrow("html.limit")
    await expect(registry.save({ ...spec, id: "art@1" })).rejects.toThrow("version separator")
  })

  test("save and rollback touch only automatic pages of the same producer", async () => {
    const { documents, capabilities, registry, spec } = setup()
    capabilities.website = pageCapability("website")
    const first = (await registry.save(spec)).spec
    const page = { roomId: "r", duckId: spec.id, type: "html", producerId: "html", title: "sketch", titleOrigin: "grant", pinned: false }
    const manual = updatedPage({ ...page, id: "manual" }, { roomId: "r", tabId: "manual", expectedVersion: 1, change: { title: "mine" } })
    const pages = [
      { ...page, id: "auto" }, manual, { ...page, id: "locked", pinned: true },
      { ...page, id: "legacy", titleOrigin: undefined },
      { ...page, id: "other", producerId: "website" },
      { ...page, id: "fallback", titleFallback: "site" },
    ]
    await documents.write(pages.map((body) => ({ kind: "tab", id: body.id, body })))
    const titles = async () => Promise.all(pages.map(async ({ id }) =>
      TabSchema.parse((await documents.read("tab", id))?.body).title))
    const change = (config: unknown): DuckSpec => ({ ...first, capabilities: [{ id: "html", config }] })
    await registry.save(change({ pageTitle: "  drawing " }), 1)
    expect(await titles()).toEqual(["drawing", "mine", "sketch", "sketch", "sketch", "drawing"])
    await registry.save(change({}), 2)
    expect(await titles()).toEqual(["drawing", "mine", "sketch", "sketch", "sketch", "site"])
    await registry.rollback(spec.id, 1, 3)
    expect(await titles()).toEqual(["sketch", "mine", "sketch", "sketch", "sketch", "sketch"])
  })
})

import { expect, test } from "bun:test"
import { type ProviderCatalog } from "@duck/contracts"
import { providersPanel } from "./providers"

const catalog: ProviderCatalog = {
  keyStoreAvailable: true,
  providers: [{
    id: "sample", name: "Sample cloud", driver: "model",
    status: { state: "connected", line: "private diagnostics" },
    models: [{ id: "tiny", name: "Tiny Model" }],
    usage: "private usage", key: { saved: true, source: "private source" },
    configSchema: { title: "private config" }, version: { version: "1", installedBy: "private user" },
  }, {
    id: "offline", name: "Offline provider", driver: "local",
    status: { state: "not-connected", line: "private error" }, models: [],
  }],
  sources: [
    { id: "cloud", providers: ["sample"], verbs: ["registry", "scan", "checkUpdate", "restart"] },
    { id: "local", providers: ["offline"], verbs: [] },
  ],
}

async function session(data = catalog) {
  const calls: unknown[] = []
  const panel = providersPanel({ async invoke(name, input) {
    calls.push([name, input])
    if (name === "providers.list") return { ok: true, payload: data }
    if (name === "providers.scan") return { ok: true, payload: {
      providers: [{ id: "alpha", name: "Local alpha", line: "private path" }],
    } }
    if (name === "providers.registry.search") return { ok: true, payload: {
      entries: [{ id: "beta", source: "cloud", name: "Beta", description: "Test entry" }],
    } }
    if (name === "providers.checkUpdate") return { ok: true, payload: {
      version: "1", available: "2", installedBy: "private owner",
    } }
    throw new Error("Unexpected provider operation")
  } })
  const controller = new AbortController()
  await panel.load(controller.signal)
  function row(fragment: string) {
    const match = panel.rows().find(row => row.text.includes(fragment))
    if (!match) throw new Error(`Missing row ${fragment}`)
    return match
  }
  const text = () => panel.rows().map(row => row.text).join("\n")
  return { calls, controller, panel, row, text }
}

test("list stays local until explicit discovery and never exposes provider diagnostics", async () => {
  const { calls, row, text } = await session()
  expect(calls).toEqual([["providers.list", {}]])
  expect(text()).toContain("connected  ·  1 model")
  expect(text()).toContain("not connected  ·  0 models")
  await row("Scan").select!()
  await row("Search registry").edit!.submit(" beta ")
  expect(calls.slice(1)).toEqual([["providers.scan", {}], ["providers.registry.search", { query: "beta" }]])
  expect(text()).toContain("Local alpha")
  expect(text()).toContain("cloud/beta")
  expect(text()).not.toContain("private")
  expect(row("cloud/beta").select).toBeUndefined()
})

test("model details use source-specific update checks and offer no runtime mutations", async () => {
  const { calls, panel, row, text } = await session()
  await row("Sample cloud").select!()
  expect(panel.pageKey!()).toBe("sample")
  expect(text()).toContain("Tiny Model")
  expect(text()).not.toContain("Restart")
  await row("Check for updates").select!()
  expect(calls.at(-1)).toEqual(["providers.checkUpdate", { providerId: "sample" }])
  expect(text()).toContain("Update available  2")
  expect(text()).not.toContain("private")
  await panel.key!("left", 0)
  await row("Offline provider").select!()
  expect(text()).not.toContain("Check for updates")
  expect(text()).toContain("No models reported")
  await row("All providers").select!()
  expect(panel.pageKey!()).toBe("")
})

test("empty catalogs omit unsupported discovery controls and a closed panel never scans", async () => {
  const empty = await session({ ...catalog, sources: [], providers: [] })
  expect(empty.text()).toContain("No providers available")
  expect(empty.panel.rows().every(row => !row.select && !row.edit)).toBe(true)
  const { calls, controller, row } = await session()
  controller.abort()
  await expect(Promise.resolve(row("Scan").select!())).rejects.toThrow()
  expect(calls).toEqual([["providers.list", {}]])
})

import { expect, test } from "bun:test"
import type { ProviderCatalog } from "@duck/contracts"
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

type Options = { reject?: boolean; unavailable?: string; next?: ProviderCatalog }

async function session(data = catalog, options: Options = {}) {
  const calls: unknown[] = []
  let snapshot = data
  const panel = providersPanel({ async invoke(name, input) {
    calls.push([name, input])
    if (name === "providers.list") return { ok: true, payload: snapshot }
    if (name === "providers.scan") return { ok: true, payload: {
      providers: [{ id: "alpha", name: "Local alpha", line: "private path" }],
    } }
    if (name === "providers.registry.search") return { ok: true, payload: {
      entries: [
        { id: "beta", source: "cloud", name: "Beta", description: "Test entry" },
        { id: "sample", source: "cloud", name: "Sample", description: "Installed" },
        { id: "offline", source: "cloud", name: "Duplicate", description: "Different owner" },
        { id: "unlisted", source: "other", name: "Other", description: "Other registry" },
      ],
    } }
    if (name === "providers.checkUpdate") return { ok: true, payload: {
      version: "1", available: "2", installedBy: "private owner",
    } }
    if (name === "providers.restart" || name === "providers.registry.install" || name === "providers.registry.remove") {
      if (options.reject) return { ok: false, error: { code: "invalid", message: "private failure" } }
      snapshot = options.next ?? data
      return { ok: true, payload: null }
    }
    throw new Error("Unexpected provider operation")
  } }, name => options.unavailable === name ? "Restart DUCCS to load updated controls" : undefined)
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

test("model details expose only the source's actions and a version check does not update the runtime", async () => {
  const { calls, panel, row, text } = await session()
  await row("Sample cloud").select!()
  expect(panel.pageKey!()).toBe("sample")
  expect(text()).toContain("Tiny Model")
  expect(row("Restart sample").edit?.value).toBe("")
  await row("Check for updates").select!()
  expect(calls.at(-1)).toEqual(["providers.checkUpdate", { providerId: "sample" }])
  expect(text()).toContain("Update available  2")
  expect(text()).not.toContain("private")
  await panel.key!("left", 0)
  await row("Offline provider").select!()
  expect(text()).not.toContain("Check for updates")
  expect(text()).not.toContain("Restart")
  expect(text()).not.toContain("Find package")
  expect(text()).toContain("No models reported")
  await row("All providers").select!()
  expect(panel.pageKey!()).toBe("")
})

test("only an explicit target and typed confirmation may restart a connected provider", async () => {
  const { calls, row, text } = await session()
  await row("Sample cloud").select!()
  const restart = row("Restart sample")
  expect(restart.text).toContain("interrupt")
  expect(restart.edit?.label).toContain("RESTART")
  await restart.edit!.submit("")
  expect(calls).toHaveLength(1)
  await Promise.all([restart.edit!.submit("RESTART"), restart.edit!.submit("RESTART")])
  await restart.edit!.submit("RESTART")
  expect(calls.slice(1)).toEqual([["providers.restart", { providerId: "sample" }], ["providers.list", {}]])
  expect(text()).not.toContain("private")
})

test("registry controls use the exact catalog source and entry, then refresh after install or removal", async () => {
  const install = await session()
  await install.row("Search registry").edit!.submit("beta")
  expect(install.row("Duplicate").edit).toBeUndefined()
  expect(install.text()).not.toContain("Install cloud/offline")
  expect(install.text()).not.toContain("Remove runtime cloud/offline")
  expect(install.text()).not.toContain("Install other/unlisted")
  const target = install.row("Install cloud/beta").edit!
  await target.submit("REMOVE")
  expect(install.calls).toHaveLength(2)
  await target.submit("INSTALL")
  expect(install.calls.slice(2)).toEqual([
    ["providers.registry.install", { source: "cloud", entryId: "beta" }], ["providers.list", {}],
  ])
  const remove = await session(catalog, { next: { ...catalog, providers: [] } })
  await remove.row("Search registry").edit!.submit("sample")
  await remove.row("Remove runtime cloud/sample").edit!.submit("REMOVE")
  expect(remove.calls.slice(2)).toEqual([
    ["providers.registry.remove", { source: "cloud", entryId: "sample" }], ["providers.list", {}],
  ])
  expect(remove.text()).toContain("No providers available")
})

test("an update requires a matching registry entry and its own confirmation", async () => {
  const { row, calls, text } = await session()
  await row("Sample cloud").select!()
  await row("Check for updates").select!()
  await row("Find package").select!()
  expect(calls.at(-1)).toEqual(["providers.registry.search", { query: "sample" }])
  const update = row("Update cloud/sample").edit!
  await update.submit("INSTALL")
  expect(calls).toHaveLength(3)
  await update.submit("UPDATE")
  expect(calls.slice(3)).toEqual([
    ["providers.registry.install", { source: "cloud", entryId: "sample" }], ["providers.list", {}],
  ])
  expect(text()).not.toContain("Update cloud/sample")
})

test("an older host shows the reason for disabled controls and failed changes are not replayed", async () => {
  const old = await session(catalog, { unavailable: "providers.restart" })
  await old.row("Sample cloud").select!()
  const disabled = old.row("Restart sample")
  expect(disabled.text).toContain("Restart DUCCS")
  expect(disabled.edit).toBeUndefined()
  expect(disabled.select).toBeUndefined()
  const rejected = await session(catalog, { reject: true })
  await rejected.row("Sample cloud").select!()
  const restart = rejected.row("Restart sample").edit!
  await restart.submit("RESTART")
  await restart.submit("RESTART")
  expect(rejected.calls.slice(1)).toEqual([["providers.restart", { providerId: "sample" }]])
  expect(rejected.text()).toContain("r reload")
  expect(rejected.text()).not.toContain("private")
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

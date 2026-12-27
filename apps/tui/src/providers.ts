import {
  hasProviderVerb, providerVerbs, type FoundProvider, type Provider, type ProviderCatalog,
  type ProviderVersion, type RegistryEntry,
} from "@duck/contracts"
import { field, link, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

// Use the status enum. A runtime's free-form diagnostics can contain environment or account data.
function summary({ name, id, status, models }: Provider) {
  const state = status.state.replaceAll("-", " ")
  return `${name}  ·  ${id}  ·  ${state}  ·  ${models.length} ${models.length === 1 ? "model" : "models"}`
}

/** Read-only discovery. The host advertises available queries by provider source. */
export function providersPanel(client: Client): Panel {
  let catalog: ProviderCatalog
  let signal: AbortSignal
  let selected: string | undefined
  let found: FoundProvider[] | undefined
  let entries: RegistryEntry[] | undefined
  let query = ""
  const checked = new Map<string, ProviderVersion>()

  async function load(lifetime: AbortSignal) {
    catalog = await request(client, "providers.list", {}, lifetime)
    signal = lifetime
    selected = undefined
    found = entries = undefined
    checked.clear()
    query = ""
  }

  async function scan() {
    found = (await request(client, "providers.scan", {}, signal)).providers
  }

  async function search(text: string) {
    const next = text.trim()
    entries = (await request(client, "providers.registry.search", { query: next }, signal)).entries
    query = next
  }

  function details(provider: Provider): PanelRow[] {
    const { id: providerId, driver, models } = provider
    const verbs = providerVerbs(catalog, providerId)
    const version = checked.get(providerId) ?? provider.version
    const rows: PanelRow[] = [
      link("‹ All providers", () => { selected = undefined }),
      { text: summary(provider), tone: "heading" },
      { text: `Driver  ${driver}` },
    ]
    if (version) {
      rows.push({ text: `Version  ${version.version}` })
      if (version.available) rows.push({ text: `Update available  ${version.available}`, tone: "author" })
      else if (checked.has(providerId)) rows.push({ text: "Up to date", tone: "subtle" })
    }
    if (verbs.includes("checkUpdate")) rows.push(link("Check for updates", async () => {
      const result = await request(client, "providers.checkUpdate", { providerId }, signal)
      checked.set(providerId, result)
    }))
    rows.push({ text: "Models", tone: "heading" })
    if (!models.length) rows.push({ text: "No models reported", tone: "subtle" })
    for (const { id, name } of models) rows.push({ text: name === id ? name : `${name}  ·  ${id}` })
    return rows
  }

  function rows(): PanelRow[] {
    const provider = catalog.providers.find(item => item.id === selected)
    if (provider) return details(provider)
    const rows: PanelRow[] = []
    if (hasProviderVerb(catalog, "scan")) {
      rows.push(link("Scan for local providers", scan))
      if (found) {
        rows.push({ text: `Found on this computer · ${found.length}`, tone: "heading" })
        for (const item of found) rows.push({ text: `${item.name}  ·  ${item.id}` })
      }
    }
    if (hasProviderVerb(catalog, "registry")) {
      rows.push(field("Search registry", query, search))
      if (entries) {
        rows.push({ text: `Registry results · ${entries.length}`, tone: "heading" })
        for (const item of entries) rows.push({ text: `${item.name}  ·  ${item.source}/${item.id}  ·  ${item.description}` })
      }
    }
    rows.push({ text: `Providers · ${catalog.providers.length}`, tone: "heading" })
    for (const item of catalog.providers) {
      rows.push(link(summary(item), () => { selected = item.id }))
    }
    if (!catalog.providers.length) rows.push({ text: "No providers available", tone: "subtle" })
    return rows
  }

  return {
    load, rows, pageKey: () => selected ?? "",
    hints: () => selected ? "Enter select   ← providers   Esc chat" : "Enter inspect or discover   Esc chat",
    key(key) { if (key === "left") { selected = undefined } },
  }
}

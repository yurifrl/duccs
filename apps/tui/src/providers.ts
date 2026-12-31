import {
  hasProviderVerb, providerVerbs, type CommandPayloads, type FoundProvider, type Provider,
  type ProviderCatalog, type ProviderVersion, type RegistryEntry,
} from "@duck/contracts"
import { confirm, field, link, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

// Use the status enum. A runtime's free-form diagnostics can contain environment or account data.
function summary({ name, id, status, models }: Provider) {
  const state = status.state.replaceAll("-", " ")
  return `${name}  ·  ${id}  ·  ${state}  ·  ${models.length} ${models.length === 1 ? "model" : "models"}`
}

type Unavailable = (operation: keyof CommandPayloads) => string | undefined
type Write = "providers.restart" | "providers.registry.install" | "providers.registry.remove"
// The web client's optional providerId would allow a global restart. Require a target in this panel.
type WriteRequest = { [K in Write]: [operation: K, input: Required<CommandPayloads[K]>] }[Write]

/** Source verbs determine what a provider can do. The connected core determines what this client may ask. */
export function providersPanel(client: Client, unavailable: Unavailable = () => undefined): Panel {
  let catalog: ProviderCatalog
  let signal: AbortSignal
  let selected: string | undefined
  let found: FoundProvider[] | undefined
  let entries: RegistryEntry[] | undefined
  let query = ""
  let notice = ""
  let pending = false
  const checked = new Map<string, ProviderVersion>()

  async function load(lifetime: AbortSignal) {
    catalog = await request(client, "providers.list", {}, lifetime)
    signal = lifetime
    selected = undefined
    found = entries = undefined
    checked.clear()
    pending = false
    query = notice = ""
  }

  function control(operation: keyof CommandPayloads, row: PanelRow): PanelRow {
    const reason = unavailable(operation)
    return reason ? { text: `${row.text}  ·  ${reason}`, tone: "subtle" } : row
  }

  function change([operation, input]: WriteRequest, word: string, target: string, text: string): PanelRow {
    const lifetime = signal
    const before = catalog
    return control(operation, { text, tone: "warning", edit: confirm(word, target, async () => {
      if (pending || lifetime.aborted || lifetime !== signal || before !== catalog) return
      pending = true
      notice = ""
      let accepted = false
      try {
        await request(client, operation, input, lifetime)
        accepted = true
        const next = await request(client, "providers.list", {}, lifetime)
        if (lifetime !== signal) return
        catalog = next
        checked.clear()
        found = undefined
        pending = false
        notice = `Updated · ${target}`
      } catch {
        // A lost reply may still mean the runtime changed. Reload the catalog before another action.
        if (lifetime === signal) notice = accepted ? "Change accepted · r refresh providers" : "Change unconfirmed · r reload"
      }
    }, () => { notice = "Cancelled" }) })
  }

  async function scan() {
    found = (await request(client, "providers.scan", {}, signal)).providers
  }

  async function search(text: string) {
    const next = text.trim()
    entries = (await request(client, "providers.registry.search", { query: next }, signal)).entries
    query = next
  }

  function packageControls({ source, id: entryId }: RegistryEntry): PanelRow[] {
    if (!source.trim() || !entryId.trim()) return []
    const registry = catalog.sources.find(item => item.id === source)
    if (!registry?.verbs.includes("registry")) return []
    const current = catalog.providers.find(item => item.id === entryId)
    if (current && !registry.providers.includes(entryId)) {
      return [{ text: "Provider ID belongs to another source", tone: "subtle" }]
    }
    const target = `${source}/${entryId}`
    const input = { source, entryId }
    if (!current || current.status.state === "not-downloaded") {
      return [change(["providers.registry.install", input], "INSTALL", target, `Install ${target}…`)]
    }
    const rows: PanelRow[] = []
    const version = checked.get(entryId) ?? current.version
    if (version?.available) {
      rows.push(change(["providers.registry.install", input], "UPDATE", target, `Update ${target} by reinstalling…`))
    }
    rows.push(change(["providers.registry.remove", input], "REMOVE", target, `Remove runtime ${target}…`))
    return rows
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
    if (verbs.includes("checkUpdate")) rows.push(control("providers.checkUpdate", link("Check for updates", async () => {
      const result = await request(client, "providers.checkUpdate", { providerId }, signal)
      checked.set(providerId, result)
      notice = ""
    })))
    if (verbs.includes("registry")) rows.push(control("providers.registry.search", link("Find package in registry", async () => {
      await search(providerId)
      selected = undefined
    })))
    if (verbs.includes("restart") && providerId && providerId.trim() === providerId) {
      rows.push(change(["providers.restart", { providerId }], "RESTART", providerId,
        `Restart ${providerId}…  May interrupt active turns.`))
    }
    rows.push({ text: "Models", tone: "heading" })
    if (!models.length) rows.push({ text: "No models reported", tone: "subtle" })
    for (const { id, name } of models) rows.push({ text: name === id ? name : `${name}  ·  ${id}` })
    return rows
  }

  function rows(): PanelRow[] {
    if (pending) return [{ text: notice || "Updating provider…", tone: "warning" }]
    const provider = catalog.providers.find(item => item.id === selected)
    if (provider) return details(provider)
    const rows: PanelRow[] = []
    if (hasProviderVerb(catalog, "scan")) {
      rows.push(control("providers.scan", link("Scan for local providers", scan)))
      if (found) {
        rows.push({ text: `Found on this computer · ${found.length}`, tone: "heading" })
        for (const item of found) rows.push({ text: `${item.name}  ·  ${item.id}` })
      }
    }
    if (hasProviderVerb(catalog, "registry")) {
      rows.push(control("providers.registry.search", field("Search registry", query, search)))
      if (entries) {
        rows.push({ text: `Registry results · ${entries.length}`, tone: "heading" })
        for (const item of entries) {
          rows.push({ text: `${item.name}  ·  ${item.source}/${item.id}  ·  ${item.description}` })
          rows.push(...packageControls(item))
        }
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
    hints: () => notice || (selected ? "Enter select   ← providers   Esc chat" : "Enter inspect or discover   Esc chat"),
    key(key) { if (key === "left") { selected = undefined } },
  }
}

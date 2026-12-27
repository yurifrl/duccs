import type { CommandReplies } from "@duck/contracts"
import { field, link, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

/** The registry resolves entry IDs. The terminal never accepts a repository URL or runs a package. */
export function marketPanel(client: Client): Panel {
  let lifetime: AbortSignal
  let query = ""
  let catalog: CommandReplies["market.list"] | undefined
  let installed: CommandReplies["skill.list"] | undefined
  let exports: CommandReplies["save.targets"] | undefined
  let entry: NonNullable<typeof catalog>["entries"][number] | undefined
  let inspection: CommandReplies["market.inspect"] | undefined
  let notice = ""

  function back() {
    entry = inspection = undefined
    notice = ""
  }

  async function inspect() {
    if (!entry) return
    const detail = await request(client, "market.inspect", { entryId: entry.id }, lifetime)
    if (detail.entryId && detail.entryId !== entry.id) throw new Error("Unexpected entry")
    inspection = detail
  }

  return {
    async load(signal) {
      lifetime = signal
      back()
      const results = await Promise.all([
        request(client, "market.list", { query }, signal).catch(() => undefined),
        request(client, "skill.list", {}, signal).catch(() => undefined),
        request(client, "save.targets", {}, signal).catch(() => undefined),
      ])
      signal.throwIfAborted()
      ;[catalog, installed, exports] = results
    },
    pageKey: () => entry?.id ?? "",
    hints: () => entry ? "Backspace catalog   Esc chat" : "Enter search or inspect   r refresh   Esc chat",
    key(key) { if (key === "backspace") back() },
    rows() {
      if (entry) {
        const rows: PanelRow[] = [link("‹ Marketplace", back), { text: `${entry.name}  ·  ${entry.kind}`, tone: "heading" },
          { text: entry.description }, { text: `${entry.author}  ·  ${entry.license}  ·  ${entry.tier}`, tone: "subtle" }]
        if (inspection) {
          rows.push({ text: `Revision  ${inspection.commit}` }, { text: `Requires  ${inspection.needs.join(", ") || "none"}` })
        } else rows.push(link("Inspect revision and requirements", async () => {
          try { await inspect() } catch { notice = "Inspection unavailable" }
        }))
        if (notice) rows.push({ text: notice, tone: "warning" })
        return rows
      }
      const rows: PanelRow[] = [field("Search marketplace", query, async text => {
        const next = text.trim()
        catalog = await request(client, "market.list", { query: next }, lifetime)
        query = next
      })]
      if (!catalog) rows.push({ text: "Marketplace unavailable", tone: "warning" })
      else if (!catalog.entries.length) rows.push({ text: "No matches", tone: "subtle" })
      for (const item of catalog?.entries ?? []) {
        rows.push(link(`${item.name}  ·  ${item.kind}  ·  ${item.tagline}`, () => { entry = item }))
      }
      rows.push({ text: `Installed skills  ·  ${installed?.skills.length ?? "unavailable"}`, tone: "heading" })
      for (const skill of installed?.skills ?? []) rows.push({ text: `${skill.name}  ·  ${skill.description}` })
      rows.push({ text: `Export destinations  ·  ${exports?.targets.length ?? "unavailable"}`, tone: "heading" })
      for (const target of exports?.targets ?? []) rows.push({ text: target.name })
      return rows
    },
  }
}

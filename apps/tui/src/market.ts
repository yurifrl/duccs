import type { CommandPayloads, CommandReplies, MarketEntry, MarketInspection } from "@duck/contracts"
import { confirm, field, link, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

type Review = MarketInspection & { expectedVersion?: number }
type Change = "install" | "update" | "uninstall"

/** Only the registry resolves sources. The terminal sends back the revision the person inspected. */
export function marketPanel(
  client: Client,
  unavailable: (operation: keyof CommandPayloads) => string | undefined = () => undefined,
): Panel {
  let lifetime: AbortSignal
  let query = ""
  let catalog: CommandReplies["market.list"] | undefined
  let installed: CommandReplies["skill.list"] | undefined
  let entry: MarketEntry | undefined
  let review: Review | undefined
  let skill: CommandPayloads["skill.create"] | undefined
  let notice = ""

  function back() {
    entry = review = skill = undefined
    notice = ""
  }

  const skills = (signal: AbortSignal) => request(client, "skill.list", {}, signal).catch(() => undefined)

  async function inspect(item: MarketEntry) {
    const signal = lifetime
    try {
      const detail = await request(client, "market.inspect", { entryId: item.id }, signal)
      if (detail.entryId !== item.id || detail.kind !== item.kind) throw new Error("Unexpected entry")
      const duck = detail.duckId ? await request(client, "duck.get", { duckId: detail.duckId }, signal) : null
      if (entry !== item || lifetime !== signal) return
      if (duck && duck.spec.id !== detail.duckId) throw new Error("Unexpected duck")
      review = { ...detail, ...(detail.duckId ? { expectedVersion: duck?.version ?? 0 } : {}) }
      if (duck?.spec.bundled) {
        review.reviewable = false
        notice = "Bundled ducks are read-only"
      } else notice = ""
    } catch {
      if (entry === item && lifetime === signal && !signal.aborted) notice = "Inspection unavailable"
    }
  }

  async function change(kind: Change, detail: Review) {
    if (detail !== review || !entry || !detail.reviewable) return
    const signal = lifetime
    const entryId = entry.id
    review = undefined
    try {
      if (kind === "uninstall") {
        if (!detail.installedCommit) return
        await request(client, "market.uninstall", { entryId, expectedCommit: detail.installedCommit }, signal)
      } else {
        const result = await request(client, `market.${kind}`, {
          entryId, expectedCommit: detail.commit,
          ...(detail.expectedVersion === undefined ? {} : { expectedVersion: detail.expectedVersion }),
        }, signal)
        if (!result.ok || result.entryId !== entryId || result.kind !== detail.kind || result.commit !== detail.commit) {
          throw new Error("Unconfirmed revision")
        }
      }
      if (detail.kind === "skill") installed = await skills(signal)
      if (entry?.id !== entryId || lifetime !== signal || signal.aborted) return
      const done = { install: "Installed", update: "Updated", uninstall: "Uninstalled" }[kind]
      notice = `${done} ${detail.name}${kind === "uninstall" ? "" : `  ·  ${detail.commit}`}`
    } catch {
      if (entry?.id === entryId && lifetime === signal && !signal.aborted) {
        notice = `Could not confirm ${kind}. Inspect again to check the current revision.`
      }
    }
  }

  function action(kind: Change, detail: Review): PanelRow {
    const label = { install: "Install", update: "Update", uninstall: "Uninstall" }[kind]
    const reason = unavailable(`market.${kind}`)
    if (reason) return { text: `${label}  ·  ${reason}`, tone: "subtle" }
    const word = detail.kind === "plugin" && kind !== "uninstall" ? `${kind} code` : kind
    return { text: `${label} ${detail.kind}…`, edit: confirm(word, detail.name,
      () => change(kind, detail), () => { notice = `${label} cancelled` }) }
  }

  function details(item: MarketEntry): PanelRow[] {
    const rows: PanelRow[] = [link("‹ Marketplace", back), { text: `${item.name}  ·  ${item.kind}`, tone: "heading" },
      { text: item.description }, { text: [item.author, item.license, item.tier].filter(Boolean).join("  ·  "), tone: "subtle" }]
    if (!review) {
      const reason = unavailable("market.inspect")
      rows.push(reason ? { text: reason } : link("Inspect revision and requirements", () => inspect(item)))
      return rows
    }
    rows.push({ text: `Revision  ${review.commit}` }, { text: `Requires  ${review.needs.join(", ") || "none"}` })
    if (review.installedCommit) rows.push({ text: `Installed revision  ${review.installedCommit}` })
    if (review.reviewable && review.duckId) rows.push({ text: review.expectedVersion
      ? `Replaces ${review.duckId} at version ${review.expectedVersion}` : `Creates duck ${review.duckId}` })
    if (!review.reviewable || (review.kind === "duck" && !review.duckId)) {
      rows.push({ text: "This source does not support reviewed changes here", tone: "subtle" })
      return rows
    }
    if (review.kind === "plugin") rows.push({ text: "Installing or updating this plugin runs code inside DUCCS.", tone: "warning" })
    rows.push(action(review.installedCommit ? "update" : "install", review))
    if (review.installedCommit) {
      if (review.kind === "duck") rows.push({ text: "Installed ducks stay in the duck library.", tone: "subtle" })
      else {
        rows.push({ text: `Uninstall removes the installed ${item.kind} folder.`, tone: "warning" })
        rows.push(action("uninstall", review))
      }
    }
    return rows
  }

  async function create(draft: CommandPayloads["skill.create"]) {
    if (skill !== draft || !draft.name) return
    const signal = lifetime
    try {
      const saved = await request(client, "skill.create", draft, signal)
      if (saved.name !== draft.name) throw new Error("Unexpected skill")
      installed = await skills(signal)
      if (lifetime !== signal || signal.aborted) return
      back()
      notice = `Created ${saved.name}`
    } catch {
      if (!signal.aborted) notice = "Could not create this skill. Check its name and try again."
    }
  }

  function rows(): PanelRow[] {
    if (entry) return details(entry)
    if (skill) {
      const draft = skill
      const rows = [link("‹ Marketplace", back), field("Skill name", draft.name, text => { draft.name = text.trim() }),
        field("Description", draft.description, text => { draft.description = text.trim() })]
      if (draft.name) rows.push({ text: "Create local skill…", edit: confirm("create", draft.name,
        () => create(draft), () => { notice = "Creation cancelled" }) })
      return rows
    }
    const rows: PanelRow[] = [field("Search marketplace", query, async text => {
      const next = text.trim()
      catalog = await request(client, "market.list", { query: next }, lifetime)
      query = next
      notice = ""
    })]
    if (!catalog) rows.push({ text: "Marketplace unavailable", tone: "warning" })
    else if (!catalog.entries.length) rows.push({ text: "No matches", tone: "subtle" })
    for (const item of catalog?.entries ?? []) {
      rows.push(link(`${item.name}  ·  ${item.kind}  ·  ${item.tagline}`, () => { notice = ""; entry = item }))
    }
    rows.push({ text: `Installed skills  ·  ${installed?.skills.length ?? "unavailable"}`, tone: "heading" })
    const reason = unavailable("skill.create")
    rows.push(reason ? { text: reason, tone: "subtle" } : link("New local skill", () => {
      notice = ""
      skill = { name: "", description: "" }
    }))
    for (const item of installed?.skills ?? []) rows.push({ text: `${item.name}  ·  ${item.description}` })
    return rows
  }

  return {
    async load(signal) {
      lifetime = signal
      back()
      const [market, local] = await Promise.all([
        request(client, "market.list", { query }, signal).catch(() => undefined), skills(signal),
      ])
      signal.throwIfAborted()
      catalog = market
      installed = local
    },
    pageKey: () => entry?.id ?? (skill ? "new skill" : ""),
    hints: () => entry || skill ? "Backspace catalog   Esc chat" : "Enter search or inspect   r refresh   Esc chat",
    key(key) { if (key === "backspace" || key === "left") back() },
    rows: () => notice ? [{ text: notice, tone: "author" }, ...rows()] : rows(),
  }
}

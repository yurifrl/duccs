import { expect, test } from "bun:test"
import { DuckDefinitionSchema, duckFromDefinition, type MarketEntry, type MarketInspection } from "@duck/contracts"
import { marketPanel } from "./market"

const entry: MarketEntry = {
  id: "gardener", kind: "skill", name: "Gardening", tagline: "Plant care", description: "Care tips",
  author: "Bee", license: "MIT", tags: [], tier: "community", source: { git: "private origin", ref: "initial" },
}
const inspection: MarketInspection = {
  entryId: entry.id, kind: entry.kind, name: entry.name, commit: "verified", needs: ["calendar"], reviewable: true,
}

async function session(options: { fail?: string; blocked?: string; detail?: MarketInspection } = {}) {
  const calls: unknown[] = []
  let detail = options.detail ?? inspection
  const signal = new AbortController()
  const skills = [{ name: "Herbs", description: "Planter sizes", path: "private path", installedAt: 0 }]
  const panel = marketPanel({ async invoke(name, input) {
    calls.push([name, input])
    if (name === options.fail) return { ok: false, error: { code: "stale", message: "private details" } }
    if (name === "market.list") return { ok: true, payload: { entries: [{ ...entry, kind: detail.kind }] } }
    if (name === "market.inspect") return { ok: true, payload: detail }
    if (name === "duck.get") {
      const spec = duckFromDefinition(DuckDefinitionSchema.parse({ name: "Gardener", instructions: "private" }), "seed", "custom")
      return { ok: true, payload: { spec, version: 4 } }
    }
    if (name === "market.install" || name === "market.update") return { ok: true, payload: { ...detail, ok: true } }
    if (name === "market.uninstall") return { ok: true, payload: null }
    if (name === "skill.list") return { ok: true, payload: { skills } }
    if (name === "skill.create") {
      const created = { ...skills[0]!, ...input as object }
      skills.push(created)
      return { ok: true, payload: created }
    }
    throw new Error("Unexpected operation")
  } }, id => id === options.blocked ? "Requires a newer host" : undefined)
  await panel.load(signal.signal)
  function row(label: string) {
    const match = panel.rows().find(row => row.text.includes(label))
    if (!match) throw new Error(`Missing row ${label}`)
    return match
  }
  async function inspect() {
    await row(entry.name).select!()
    await row("Inspect revision").select!()
  }
  const text = () => panel.rows().map(row => row.text).join("\n")
  return { calls, panel, text, row, inspect, signal, respond(next: MarketInspection) { detail = next } }
}

test("failure of one source preserves the other marketplace section without exposing diagnostics", async () => {
  const sources = [["market.list", entry.name], ["skill.list", "Herbs"]] as const
  await Promise.all(sources.map(async ([missing, label]) => {
    const { calls, text } = await session({ fail: missing })
    expect(calls).toHaveLength(2)
    const visible = text()
    expect(visible).toContain("unavailable")
    expect(visible).not.toContain(label)
    expect(visible).not.toContain("private")
    for (const [name, title] of sources) if (name !== missing) expect(visible).toContain(title)
  }))
})

test("search and selection wait for inspection and typed consent before changing a catalog entry", async () => {
  const { panel, calls, row, text } = await session()
  await row("Search marketplace").edit!.submit("  Plant  ")
  await row(entry.name).select!()
  expect(panel.pageKey!()).toBe(entry.id)
  expect(calls.slice(2)).toEqual([["market.list", { query: "Plant" }]])
  expect(text()).not.toContain("private")
  expect(text()).not.toContain("verified")
  await row("Inspect revision").select!()
  expect(calls.slice(3)).toEqual([["market.inspect", { entryId: entry.id }]])
  expect(text()).toContain("verified")
  expect(text()).toContain("calendar")
  const install = row("Install skill").edit!
  expect(install.value).toBe("")
  await install.submit("")
  expect(calls).toHaveLength(4)
  await install.submit("install")
  expect(calls.slice(4)).toEqual([
    ["market.install", { entryId: entry.id, expectedCommit: "verified" }], ["skill.list", {}],
  ])
  expect(text()).toContain("Installed Gardening")
  await install.submit("install")
  expect(calls).toHaveLength(6)
  await panel.key!("backspace", 0)
  expect(row("Search marketplace").edit?.value).toBe("Plant")
  expect(text()).not.toContain("verified")
})

test("mismatched inspections stay hidden and a successful retry clears the error", async () => {
  const { respond, row, text } = await session()
  await row(entry.name).select!()
  respond({ ...inspection, entryId: "another", commit: "foreign revision" })
  await row("Inspect revision").select!()
  expect(text()).not.toContain("foreign revision")
  expect(text()).toContain("Inspection unavailable")
  respond(inspection)
  await row("Inspect revision").select!()
  expect(text()).toContain("verified")
  expect(text()).not.toContain("Inspection unavailable")
})

test("duck and starter duck updates name the reviewed commit and live duck revision", async () => {
  await Promise.all((["duck", "skill"] as const).map(async kind => {
    const detail = { ...inspection, kind, duckId: "seed", installedCommit: "prior" }
    const { calls, row, text, inspect } = await session({ detail })
    await inspect()
    expect(text()).toContain("Replaces seed at version 4")
    expect(text()).not.toContain("private")
    if (kind === "duck") expect(text()).not.toContain("Uninstall")
    await row(`Update ${kind}`).edit!.submit("update")
    expect(calls).toContainEqual(["market.update", { entryId: entry.id, expectedVersion: 4, expectedCommit: "verified" }])
    expect(text()).toContain("Updated Gardening")
  }))
})

test("plugin changes disclose execution and uninstall checks the installed commit", async () => {
  const { calls, row, text, inspect } = await session({ detail: { ...inspection, kind: "plugin", installedCommit: "prior" } })
  await inspect()
  expect(text()).toContain("runs code inside DUCCS")
  const update = row("Update plugin").edit!
  expect(update.label).toContain("update code")
  await update.submit("update")
  expect(calls).toHaveLength(3)
  await row("Uninstall plugin").edit!.submit("uninstall")
  expect(calls.at(-1)).toEqual(["market.uninstall", { entryId: entry.id, expectedCommit: "prior" }])
  expect(text()).toContain("Uninstalled Gardening")
})

test("unsupported sources, missing host permissions and failed writes do not leave runnable stale actions", async () => {
  const [unknown, restricted, stale] = await Promise.all([
    session({ detail: { ...inspection, reviewable: undefined } }), session({ blocked: "market.install" }), session({ fail: "market.install" }),
  ])
  await Promise.all([unknown.inspect(), restricted.inspect(), stale.inspect()])
  expect(unknown.text()).toContain("does not support reviewed changes")
  expect(unknown.text()).not.toContain("Install skill")
  expect(restricted.row("Requires a newer host").edit).toBeUndefined()
  await stale.row("Install skill").edit!.submit("install")
  expect(stale.text()).toContain("Inspect again")
  expect(stale.text()).not.toContain("private")
  expect(stale.text()).not.toContain("Install skill")
})

test("creating a local skill requires confirmation and refreshes the installed list", async () => {
  const { calls, row, text } = await session()
  await row("New local skill").select!()
  await row("Skill name").edit!.submit("  Sage ")
  await row("Description").edit!.submit("Sage care")
  await row("Create local skill").edit!.submit("create")
  expect(calls.slice(2)).toEqual([["skill.create", { name: "Sage", description: "Sage care" }], ["skill.list", {}]])
  expect(text()).toContain("Created Sage")
  expect(text()).toContain("Sage care")
  expect(text()).not.toContain("private")
})

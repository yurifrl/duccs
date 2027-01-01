import { expect, test } from "bun:test"
import { duckForImport, operations, type DuckSpec } from "@duck/contracts"
import { ducksPanel } from "./ducks"

const seed = duckForImport({
  id: "reader", name: "Reader", instructions: "Read first", capabilities: ["canvas"],
  routines: [{ id: "read", name: "Read changes", instruction: "Summarize", on: { kind: "file", pattern: "*.md" } }],
})

async function workshop(spec: DuckSpec = seed, conflict = false) {
  let saved = { spec, version: 2 }
  let refreshes = 0
  const opened: string[] = []
  const calls: { name: string; input: unknown }[] = []
  const panel = ducksPanel({ async invoke(name, input) {
    calls.push({ name, input })
    const ok = (payload: unknown) => ({ ok: true as const, payload })
    if (name === "duck.list") return ok({ ducks: [{ id: saved.spec.id, name: saved.spec.name }] })
    if (name === "duck.get") return ok(saved)
    if (name === "duck.versions") return ok({ versions: [1, 2] })
    if (name === "duck.rollback") return ok(saved = { spec: seed, version: 3 })
    if (name === "duck.save") {
      if (conflict) return { ok: false, error: { code: "conflict", message: "private failure details" } }
      const update = operations[name].input.parse(input)
      saved = { spec: update.spec, version: update.expectedVersion + 1 }
      return ok(null)
    }
    if (name === "settings.public") return ok({
      revision: "revision", models: [{ provider: "test", model: "local" }], capabilityIds: ["canvas", "private", "page"],
      capabilities: [
        { id: "canvas", description: "Draw", configSchema: {
          type: "object", properties: { renderer: { type: "string", enum: ["first", "second"] } },
        } },
        { id: "page", description: "Page", configSchema: {
          type: "object", required: ["title"], properties: { title: { type: "string", minLength: 1 } },
        } },
      ],
      capabilityDefaults: { canvas: { renderer: "second" } },
    })
    if (name === "skill.list") return ok({ skills: [{ name: "docs", description: "Write", path: "/skills/docs", installedAt: 0 }] })
    if (name === "duck.memory.get") return ok({
      duckId: "reader", version: 8, entries: [{ id: "fact", text: "Old", at: 12, source: "learned" }],
    })
    if (name === "duck.memory.set" || name === "routine.run") return ok(null)
    if (name === "prompt.resolve") return ok({
      duckId: "reader", system: "hidden", sections: [{ id: "a", order: 1, source: "instructions", text: "Read first" }],
      tools: [{ name: "draw", description: "hidden", source: "canvas" }],
      input: { digest: "hidden", instruction: "hidden", blind: false }, estimate: { tokens: 3, costUsd: 0 },
    })
    if (name === "room.direct.open") {
      const { duckId } = operations[name].input.parse(input)
      if (conflict) return { ok: false, error: { code: "invalid", message: "private failure details" } }
      return ok({ id: "dm", kind: "direct", name: "Reader", duckIds: [duckId], fanOutPerSave: 1 })
    }
    if (name === "replay.list") return ok({ changes: ["room", "other"].map(roomId => ({
      roomId, path: roomId + ".md", id: "change", hash: "h", at: 42, diff: "hidden",
    })) })
    if (name === "replay.run") return ok({
      conversationId: "hidden", parts: [{ type: "text", text: "Answer" }], timings: {}, tokens: 9, costUsd: 1,
    })
    throw new Error(`Unexpected operation ${name}`)
  } }, async () => { refreshes++ }, async room => { opened.push(room.id) }, "room")
  await panel.load(new AbortController().signal)
  const rows = () => panel.rows().map(item => item.text).join("\n")
  const row = (label: string) => {
    const item = panel.rows().find(item => item.text.startsWith(label))
    if (!item) throw new Error(`Missing ${label}`)
    return item
  }
  const select = (label: string) => row(label).select!()
  const submit = (label: string, value: string) => row(label).edit!.submit(value)
  const key = (name: string) => panel.key!(name, 0)
  const inputs = (operation: string) => calls.filter(call => call.name === operation).map(call => call.input)
  return { panel, rows, row, select, submit, key, inputs, opened, saved: () => saved, refreshes: () => refreshes }
}

test("a personal draft saves once with the original revision and keeps its public grants", async () => {
  const { select, submit, key, rows, saved, inputs, refreshes } = await workshop()
  await select("Reader")
  await submit("Name", "Reviewer")
  await submit("Instructions", "Read first\nThen review")
  await select("[x] Enabled")
  await select("Model")
  await select("test / local")
  await select("Thinking")
  await select("Skills")
  await select("[ ] docs")
  await key("b")
  await select("Limits")
  await submit("Max turns", "0")
  expect(rows()).toContain("Max turns  12")
  await submit("Max turns", "3")
  await key("b")
  expect(inputs("duck.save")).toEqual([])
  await Promise.all([key("s"), key("s")])
  expect(saved().spec).toMatchObject({
    id: "reader", name: "Reviewer", instructions: "Read first\nThen review", enabled: false, skills: ["docs"],
    model: { provider: "test", model: "local", thinking: "low" }, limits: { maxTurns: 3 }, capabilities: seed.capabilities,
  })
  expect(inputs("duck.save")).toEqual([{ duckId: "reader", spec: saved().spec, expectedVersion: 2 }])
  expect(refreshes()).toBe(1)
  expect(rows()).toContain("v3")
})

test("new drafts cannot replace existing IDs; routines and a free ID save as version zero", async () => {
  const { submit, select, key, inputs, saved } = await workshop()
  await submit("+ New duck", "reader")
  await key("s")
  expect(inputs("duck.save")).toHaveLength(0)
  await submit("ID", "other")
  await submit("Name", "Other")
  await select("Routines")
  await submit("+ Add routine", "Check")
  await select("[ ] file")
  await submit("pattern", "*.go")
  await submit("Instruction", "Check this")
  await key("b")
  await key("b")
  await key("s")
  expect(saved().spec.routines[0]).toMatchObject({ name: "Check", instruction: "Check this", on: { kind: "file", pattern: "*.go" } })
  expect(inputs("duck.save")).toEqual([{ duckId: "other", spec: saved().spec, expectedVersion: 0 }])
})

test("copy import and export never carry driver, privileged grants or plugin triggers", async () => {
  const { select, submit, rows, key, saved, inputs } = await workshop()
  await submit("+ Import", "name: invalid")
  expect(rows()).toContain("+ Import")
  await submit("+ Import", `id: imported
name: Imported
instructions: Read
driver: private-driver
capabilities: [{ id: access, config: { secret: hidden } }]
routines: [{id: x, name: custom, on: {kind: external, config: hidden}, instruction: Go}]`)
  await select("Export personal copy")
  expect(rows()).not.toContain("hidden")
  expect(rows()).not.toContain("private-driver")
  const exported = JSON.parse(rows().split("\n").at(-1)!)
  expect(exported).toMatchObject({ id: "imported", origin: "custom", capabilities: [], routines: [] })
  await key("b")
  await key("s")
  expect(JSON.stringify(inputs("duck.save"))).not.toContain("hidden")
  expect(saved().spec).toEqual(exported)
})

test("bundled definitions are read-only; copying leaves the original untouched", async () => {
  const { select, submit, row, key, inputs } = await workshop({ ...seed, bundled: true, origin: "installed" })
  await select("Reader")
  expect(row("Name").edit).toBeUndefined()
  expect(row("Capabilities").select).toBeUndefined()
  await select("Version history")
  expect(row("v1").select).toBeUndefined()
  await key("b")
  await select("Make a personal copy")
  await submit("ID", "mine")
  await key("s")
  expect(inputs("duck.save")[0]).toMatchObject({ duckId: "mine", expectedVersion: 0, spec: { origin: "custom", capabilities: [] } })
})

test("grant changes are staged, confirmed by ID and sent only on explicit save", async () => {
  const { select, submit, key, rows, inputs, saved, panel } = await workshop()
  await select("Reader")
  await select("Capabilities")
  await select("[ ] private · private settings")
  await select("[ ] page")
  await key("b")
  await key("s")
  expect(panel.hints()).toContain("Check page")
  await select("Capabilities")
  await submit("  title", "Notes")
  await select("[x] canvas")
  await key("b")
  await key("s")
  expect(rows()).toContain("revoke canvas, grant private, grant page")
  await select("Cancel")
  expect(inputs("duck.save")).toHaveLength(0)
  await key("s")
  await submit("Confirm", "yes")
  expect(inputs("duck.save")).toEqual([{
    duckId: "reader", spec: saved().spec, expectedVersion: 2, grantChanges: ["canvas", "private", "page"],
  }])
  expect(saved().spec.capabilities).toEqual([{ id: "private", config: {} }, { id: "page", config: { title: "Notes" } }])
})

test("a new duck receives only explicitly confirmed grants and published defaults", async () => {
  const { select, submit, key, inputs, saved } = await workshop()
  await submit("+ New duck", "extra")
  await select("Capabilities")
  await select("[ ] private")
  await select("[ ] canvas")
  await key("b")
  await key("s")
  expect(inputs("duck.save")).toHaveLength(0)
  await submit("Confirm", "yes")
  expect(inputs("duck.save")[0]).toMatchObject({ duckId: "extra", expectedVersion: 0, grantChanges: ["private", "canvas"] })
  expect(saved().spec.capabilities).toEqual([{ id: "private", config: {} }, { id: "canvas", config: { renderer: "second" } }])
})

test("existing grants keep draft values on toggling and reset to the published defaults", async () => {
  const { select, key, rows, saved, panel } = await workshop()
  await select("Reader")
  await select("Capabilities")
  const index = panel.rows().findIndex(row => row.text.includes("renderer"))
  await panel.key!("right", index)
  await select("[x] canvas")
  await select("[ ] canvas")
  expect(rows()).toContain("renderer  first")
  await select("  Reset canvas")
  expect(rows()).toContain("renderer  second")
  await key("b")
  await key("s")
  expect(saved().spec.capabilities).toEqual([{ id: "canvas", config: { renderer: "second" } }])
})

test("rollback requires explicit confirmation and pins both versions", async () => {
  const { select, submit, inputs } = await workshop()
  await select("Reader")
  await select("Version history")
  await select("Restore v1")
  await submit("Confirm", "")
  expect(inputs("duck.rollback")).toHaveLength(0)
  await select("Restore v1")
  await submit("Confirm", "yes")
  expect(inputs("duck.rollback")).toEqual([{ duckId: "reader", version: 1, expectedVersion: 2 }])
})

test("memory edits use the memory revision without touching a pending definition", async () => {
  const { select, submit, key, inputs, rows } = await workshop()
  await select("Reader")
  await submit("Name", "Pending")
  await select("Memories")
  await submit("Memory 1", "Rewritten")
  await submit("+ Add memory", "Added")
  await select("Remove memory 1")
  await key("s")
  expect(inputs("duck.memory.set")[0]).toMatchObject({ duckId: "reader", expectedVersion: 8, entries: [{ source: "manual", text: "Added" }] })
  expect(inputs("duck.save")).toHaveLength(0)
  expect(rows()).toContain("Pending")
})

test("failed writes keep the draft and never expose error detail or silently rebase", async () => {
  const { panel, select, submit, key, inputs, rows } = await workshop(seed, true)
  await select("Reader")
  await submit("Name", "Unsent")
  await key("s")
  expect(rows()).toContain("Unsent")
  expect(panel.hints()).toContain("unconfirmed")
  expect(panel.hints()).not.toContain("private")
  expect(inputs("duck.get")).toHaveLength(1)
  await key("b")
  await select("Cancel")
  expect(rows()).toContain("Unsent")
})

test("messaging a saved duck opens its direct message, asking first when a draft would be lost", async () => {
  const { select, submit, key, inputs, opened, rows } = await workshop()
  await select("Reader")
  await select("Message this duck")
  expect(inputs("room.direct.open")).toEqual([{ duckId: "reader" }])
  expect(opened).toEqual(["dm"])
  await submit("Name", "Unsent")
  await select("Message this duck")
  expect(rows()).toContain("Discard unsaved changes")
  await select("Cancel")
  expect(opened).toHaveLength(1)
  await select("Message this duck")
  await submit("Confirm", "yes")
  expect(opened).toEqual(["dm", "dm"])
  await key("b")
  await submit("Confirm", "yes")
  await submit("+ New duck", "extra")
  expect(rows()).not.toContain("Message this duck")
})

test("a refused direct message opens nothing and keeps the error detail off the screen", async () => {
  const { select, opened, panel } = await workshop(seed, true)
  await select("Reader")
  await select("Message this duck")
  expect(opened).toEqual([])
  expect(panel.hints()).toContain("Direct message unavailable")
  expect(panel.hints()).not.toContain("private")
})

test("public prompt preview and confirmed replay or routine are scoped to the current room", async () => {
  const { select, submit, key, inputs, rows } = await workshop()
  await select("Reader")
  await select("Preview saved prompt")
  expect(rows()).toContain("Read first")
  expect(rows()).not.toContain("hidden")
  await key("b")
  await select("Routines")
  await select("Read changes")
  await select("Run in current room")
  expect(inputs("routine.run")).toHaveLength(0)
  await submit("Confirm", "yes")
  expect(inputs("routine.run")).toEqual([{ duckId: "reader", routineId: "read", roomId: "room" }])
  await key("b")
  await key("b")
  await select("Replay a recorded change")
  expect(rows()).not.toContain("other.md")
  await select("room.md")
  expect(inputs("replay.run")).toHaveLength(0)
  await submit("Confirm", "yes")
  expect(inputs("replay.run")).toEqual([{ duckId: "reader", changeId: "change", roomId: "room" }])
  expect(rows()).toContain("Answer")
  expect(rows()).not.toContain("hidden")
})

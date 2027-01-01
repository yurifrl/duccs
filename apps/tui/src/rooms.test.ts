import { expect, test } from "bun:test"
import { DEFAULT_CHANNEL_CERTAINTY, MAX_PARALLEL_TURNS_PER_ROOM, operations, type Room } from "@duck/contracts"
import { roomPanel } from "./rooms"

const garden: Room = { id: "garden", name: "Garden", duckIds: ["sprout"], fanOutPerSave: 1 }
const model = { provider: "sample", model: "small" }

async function session(initial = garden, reject = false) {
  let room = initial
  const changed: (Room | undefined)[] = []
  const writes: unknown[] = []
  const calls: string[] = []
  const panel = roomPanel({ async invoke(name, input) {
    calls.push(name)
    if (name === "room.list") return { ok: true, payload: { rooms: [room] } }
    if (name === "duck.list") return { ok: true, payload: { ducks: [
      { id: "sprout", name: "Rose" }, { id: "fern", name: "Bee" }, { id: "bee", name: "Bee" },
    ] } }
    if (name === "settings.public") return { ok: true, payload: {
      revision: "one", models: [model], capabilities: [], capabilityDefaults: {},
    } }
    writes.push([name, input])
    if (reject) return { ok: false, error: { code: "invalid", message: "private error" } }
    if (name === "room.settings.set") {
      room = { ...room, ...operations[name].input.parse(input).settings }
    } else if (name === "room.roster.add" || name === "room.roster.remove") {
      const { duckId } = operations[name].input.parse(input)
      const ids = room.duckIds
      room = { ...room, duckIds: name === "room.roster.add" ? [...ids, duckId] : ids.filter(id => id !== duckId) }
    } else if (name === "room.read" || name === "room.clear" || name === "room.delete") {
      room = { ...room, description: "Refreshed" }
      return { ok: true, payload: null }
    } else throw new Error("Unexpected operation")
    return { ok: true, payload: room }
  } }, garden, async latest => { changed.push(latest) })
  const controller = new AbortController()
  await panel.load(controller.signal)
  function row(fragment: string) {
    const result = panel.rows().find(row => row.text.includes(fragment))
    if (!result) throw new Error(`Missing row ${fragment}`)
    return result
  }
  const select = (fragment: string) => row(fragment).select!()
  const edit = (fragment: string, text: string) => row(fragment).edit!.submit(text)
  const save = () => panel.key!("s", 0)
  return { panel, controller, changed, writes, calls, row, select, edit, save }
}

test("invite by name and ID directly, with no implicit membership or duplicate submission", async () => {
  const { panel, writes, changed, calls } = await session()
  expect(calls.sort()).toEqual(["duck.list", "room.list"])
  const first = panel.rows()[0]
  expect(first.text).toContain("Invite Bee")
  expect(first.text).toContain("fern")
  expect(writes).toEqual([])
  await Promise.all([first.select!(), first.select!()])
  expect(writes).toEqual([["room.roster.add", { roomId: "garden", duckId: "fern" }]])
  expect(changed).toEqual([{ ...garden, duckIds: ["sprout", "fern"] }])
})

test("removal uses current membership and requires explicit confirmation", async () => {
  const { row, changed, writes, edit } = await session({ ...garden, duckIds: ["fern", "absent"] })
  expect(row("absent").text).toContain("Remove")
  expect(row("revokes").text).toContain("access")
  expect(row("fern").edit?.label).toContain("REMOVE")
  await edit("fern", "")
  expect(writes).toEqual([])
  await edit("fern", "REMOVE")
  expect(writes).toEqual([["room.roster.remove", { roomId: garden.id, duckId: "fern" }]])
  expect(changed[0]?.duckIds).toEqual(["absent"])
})

test("settings are a validated patch and do not silently disappear behind a roster update", async () => {
  const { select, edit, changed, writes, save, panel } = await session()
  await edit("Parallel turns", String(MAX_PARALLEL_TURNS_PER_ROOM + 1))
  await edit("Certainty", "")
  await edit("Certainty", "1.2")
  await save()
  expect(writes).toEqual([])
  await edit("Description", "  Plant care  ")
  await edit("Parallel turns", "2")
  await select("Invite")
  expect(panel.hints()).toContain("Unsaved")
  expect(writes).toEqual([])
  await Promise.all([save(), save()])
  const settings = { description: "Plant care", parallelLimit: 2 }
  expect(writes).toEqual([["room.settings.set", { roomId: garden.id, settings }]])
  expect(changed).toEqual([{ ...garden, ...settings }])
})

test("configure the agent from defaults and choose a public model, thinking and routing rules", async () => {
  const { select, edit, changed, row } = await session()
  await select("Channel agent")
  expect(row("Certainty").edit?.value).toBe(String(DEFAULT_CHANNEL_CERTAINTY))
  await edit("Certainty", "0.25")
  await edit("Add routing rule", " Old rule ")
  await edit("Add routing rule", "Other rule")
  await edit("Rule 1", "  Ask Rose  ")
  await edit("Rule 2", "")
  await select("Agent model")
  await select("sample / small")
  await select("Thinking")
  await select("high")
  await select("Save room settings")
  expect(changed[0]?.agent).toEqual({
    enabled: true, rules: ["Ask Rose"], certainty: 0.25, model: { ...model, thinking: "high" },
  })
})

test("resetting the model retains the agent's other settings", async () => {
  const agent = { enabled: false, rules: ["Ask Bee"], certainty: 0.7 }
  const { select, save, changed } = await session({ ...garden, agent: { ...agent, model } })
  await select("Agent model")
  await select("app default")
  await save()
  expect(changed[0]?.agent).toEqual(agent)
})

test("mark read and confirmed clear fetch current metadata, confirmed delete keeps files", async () => {
  const read = await session()
  await read.select("Mark as read")
  expect(read.changed[0]?.description).toBe("Refreshed")
  expect(read.writes).toEqual([["room.read", { roomId: garden.id }]])
  const clear = await session()
  await clear.edit("Clear history", "DELETE")
  expect(clear.writes).toEqual([])
  await clear.edit("Clear history", "CLEAR")
  expect(clear.writes).toEqual([["room.clear", { roomId: garden.id }]])
  expect(clear.changed[0]?.description).toBe("Refreshed")
  const remove = await session()
  await remove.edit("Delete room", "")
  expect(remove.writes).toEqual([])
  await remove.edit("Delete room", "DELETE")
  expect(remove.writes).toEqual([["room.delete", { roomId: garden.id }]])
  expect(remove.changed).toEqual([undefined])
})

test("a direct message offers only what every room has, under its duck's current name", async () => {
  const { panel, edit, row, writes } = await session({ ...garden, kind: "direct", name: "Old name" })
  expect(panel.rows().map(row => row.text.split("…")[0])).toEqual(["Manage direct message with Rose", "Mark as read", "Clear history", "Delete room"])
  expect(panel.hints()).not.toContain("invite")
  expect(row("Clear history").edit?.label).toBe("Type CLEAR · direct message with Rose")
  expect(row("Delete room").edit?.label).toBe("Type DELETE · direct message with Rose")
  await edit("Delete room", "DELETE")
  expect(writes).toEqual([["room.delete", { roomId: garden.id }]])
})

test("lost replies are never replayed and closed panels do not submit", async () => {
  const failed = await session(garden, true)
  const invite = failed.row("Invite").select!
  await invite()
  await invite()
  expect(failed.writes).toHaveLength(1)
  expect(failed.changed).toEqual([])
  expect(failed.panel.hints()).toBe("Change unconfirmed · r reload")
  const abandoned = await session()
  abandoned.controller.abort()
  await abandoned.edit("Delete room", "DELETE")
  expect(abandoned.writes).toEqual([])
})

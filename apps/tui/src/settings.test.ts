import { expect, test } from "bun:test"
import { operations, type CommandReplies } from "@duck/contracts"
import { controls, settingsPanel } from "./settings"

const model = { provider: "sample", model: "first" }
const other = { provider: "sample", model: "second" }
const initial: CommandReplies["settings.public"] = {
  revision: "one",
  defaultModel: { ...model, thinking: "medium" },
  models: [model, other],
  capabilities: [{
    id: "sample.pages",
    description: "Publish pages",
    groups: [{ id: "content", title: "Page content", fields: ["titles"] }],
    configSchema: {
      type: "object", required: ["renderer"],
      properties: {
        renderer: { type: "string", enum: ["plain", "cards"] },
        titles: { type: "object", properties: { main: { type: "string", minLength: 2 } } },
        show: { type: "boolean" },
        limit: { type: "integer", minimum: 1 },
      },
    },
  }],
  capabilityDefaults: { "sample.pages": { renderer: "plain", titles: { main: "Index" } } },
}

test("a missing required choice explains how to set it while inherited defaults stay valid", () => {
  const render = (config: unknown) => controls(initial.capabilities[0], config, () => {}, () => {})
  expect(render({}).some(row => row.text.includes("Choose plain or cards with ← or →"))).toBe(true)
  expect(render(undefined).some(row => row.tone === "warning")).toBe(false)
  expect(render({ renderer: "cards" }).some(row => row.tone === "warning")).toBe(false)
})

async function session(reject = false) {
  const calls: string[] = []
  let projection = initial
  const panel = settingsPanel({ async invoke(name, input) {
    calls.push(name)
    if (name === "settings.public") return { ok: true, payload: projection }
    if (name !== "settings.update") throw new Error("Unexpected operation")
    const update = operations["settings.update"].input.parse(input)
    if (reject) return { ok: false, error: { code: "conflict", message: "private failure details" } }
    expect(update.revision).toBe(projection.revision)
    projection = { ...update, models: initial.models, capabilities: initial.capabilities, revision: "two" }
    return { ok: true, payload: null }
  } })
  const reload = () => panel.load(new AbortController().signal)
  await reload()
  const text = () => panel.rows().map(row => row.text).join("\n")
  function index(label: string) {
    const i = panel.rows().findIndex(row => row.text.includes(label))
    if (i === -1) throw new Error(`Missing ${label}`)
    return i
  }
  const row = (label: string) => panel.rows()[index(label)]
  const key = (name: string, label?: string) => panel.key!(name, label ? index(label) : 0)
  return { calls, panel, reload, text, row, key, saved: () => projection }
}

test("public settings edit a nested group, cycle choices, save once and re-read the revision", async () => {
  const { text, calls, key, row, saved } = await session()
  expect(text()).toContain("Page content")
  await key("s")
  expect(calls).toEqual(["settings.public"])
  await key("right", "Default model")
  await key("left", "renderer")
  await row("main").edit!.submit("Guide")
  await row("show").select!()
  await row("limit").edit!.submit("4")
  expect(text()).toContain("unsaved changes")
  expect(saved()).toBe(initial)
  await Promise.all([key("s"), key("s")])
  expect(calls).toEqual(["settings.public", "settings.update", "settings.public"])
  expect(saved().defaultModel).toEqual({ ...other, thinking: "medium" })
  expect(saved().capabilityDefaults).toEqual({
    "sample.pages": { renderer: "cards", titles: { main: "Guide" }, show: true, limit: 4 },
  })
  expect(text()).toContain("Settings saved")
  await row("Default model").select!()
  await key("x", "renderer")
  await row("[s] Save").select!()
  expect(saved().defaultModel).toBeUndefined()
  expect(saved().capabilityDefaults).toEqual({})
  expect(text()).toContain("app default")
})

test("validation blocks an invalid draft, reload restores saved fields and reset can remove a required override", async () => {
  const { calls, text, key, row, reload } = await session()
  await row("limit").edit!.submit("invalid")
  expect(text()).toContain("finite number")
  await row("main").edit!.submit("x")
  await row("▾").select!()
  await key("s")
  expect(calls).toEqual(["settings.public"])
  expect(text()).toContain("Check sample.pages")
  expect(text()).toContain("titles.main")
  await reload()
  expect(row("main").edit!.value).toBe("Index")
  await row("Reset").select!()
  expect(row("main").edit!.value).toBe("")
  await key("s")
  expect(text()).toContain("Settings saved")
})

test("a rejected write keeps the edit and never renders backend error details", async () => {
  const { calls, key, row, text } = await session(true)
  await row("main").edit!.submit("Draft")
  await key("s")
  expect(text()).toContain("Save unconfirmed")
  expect(text()).not.toContain("private failure details")
  expect(row("main").edit!.value).toBe("Draft")
  expect(calls).toEqual(["settings.public", "settings.update"])
})

test("aborted reads and documents outside the public contract never populate settings", async () => {
  const panel = settingsPanel({ async invoke() {
    return { ok: true, payload: { ...initial, providers: { private: "private value" } } }
  } })
  await expect(panel.load(AbortSignal.abort())).rejects.toThrow()
  await expect(panel.load(new AbortController().signal)).rejects.toThrow()
  expect(panel.rows().map(row => row.text).join(" ")).not.toContain("private")
})

import { expect, test } from "bun:test"
import type { Surface } from "@duck/contracts"
import { pagesPanel } from "./pages"

const roomId = "garden"
const current: Surface = {
  id: "weather", title: "Forecast", roomId, version: 7, ownerDuckId: "fern",
  renderer: "openui", placement: "tab", sourceHash: "weather-report",
}
const tab = { id: "dashboard", title: "Weather board", roomId, type: "canvas.openui", surfaceId: current.id, version: 3 }
const publication = { roomId, surfaceId: current.id, version: current.version }
const action = { name: "forecast", elementId: "day", params: { days: 5 } }
const draft = { sourceHash: "draft", at: 200 }

async function session(reply: Surface = current) {
  const calls: unknown[] = []
  let changed = 0
  const panel = pagesPanel({ async invoke(name, input) {
    calls.push([name, input])
    if (name === "tab.list") return { ok: true, payload: { tabs: [], pages: [
      tab, { ...tab, roomId: "foreign", id: "private", title: "Other room" },
    ] } }
    if (name === "surface.list") return { ok: true, payload: { surfaces: [
      current, { ...current, roomId: "foreign", id: "other", title: "Other surface" },
      { ...current, draft, id: "draft", title: "Unfinished" },
    ] } }
    if (name === "surface.read") return { ok: true, payload: {
      surface: reply, source: {}, elementIds: ["day"], actions: [action, { ...action, elementId: "missing" }],
    } }
    if (name === "page.update" || name === "surface.comment") return { ok: true, payload: null }
    if (name === "surface.action") return { ok: true, payload: { kind: "handled", version: 8 } }
    throw new Error("Unexpected operation")
  } }, roomId, async () => { changed++ })
  await panel.load(new AbortController().signal)
  function row(label: string) {
    const match = panel.rows().find(row => row.text.includes(label))
    if (!match) throw new Error(`Missing row ${label}`)
    return match
  }
  return { panel, row, calls, changed: () => changed, open: () => row(tab.title).select!() }
}

test("the page list omits drafts and foreign pages, and opening reads exactly the published version", async () => {
  const { calls, panel, open, changed } = await session()
  expect(panel.rows().map(row => row.text)).toEqual([tab.title])
  expect(calls).toHaveLength(2)
  expect(calls).toContainEqual(["tab.list", { roomId }])
  expect(calls).toContainEqual(["surface.list", { roomId }])
  await open()
  expect(calls.slice(2)).toEqual([["surface.read", publication]])
  expect(panel.rows().some(row => row.text.includes("missing"))).toBe(false)
  expect(changed()).toBe(0)
  await panel.key!("backspace", 0)
  expect(panel.rows().map(row => row.text)).toEqual([tab.title])
})

test("stale, foreign, draft and mismatched reads cannot expose comments or actions", async () => {
  await Promise.all([{ version: 6 }, { roomId: "other" }, { draft }, { id: "other" }].map(async bad => {
    const { calls, panel, open, changed } = await session({ ...current, ...bad })
    await expect(Promise.resolve(open())).rejects.toThrow()
    expect(panel.rows().map(row => row.text)).toEqual([tab.title])
    expect(calls.slice(2)).toEqual([["surface.read", publication]])
    expect(changed()).toBe(0)
  }))
})

test("pin and rename use the independent tab revision", async () => {
  const pin = await session()
  await pin.open()
  await pin.row("Pin page").select!()
  const reference = { roomId, tabId: tab.id, expectedVersion: tab.version }
  expect(pin.calls.slice(3)).toEqual([["page.update", { ...reference, change: { pinned: true } }]])
  expect(pin.changed()).toBe(1)
  const rename = await session()
  await rename.open()
  await rename.row("Rename").edit!.submit("  Reports  ")
  expect(rename.calls.slice(3)).toEqual([["page.update", { ...reference, change: { title: "Reports" } }]])
  expect(rename.changed()).toBe(1)
})

test("comments and confirmed declared actions carry the selected element and publication", async () => {
  const comment = await session()
  await comment.open()
  await comment.row("Comment on day").edit!.submit("  Rain?  ")
  expect(comment.calls.slice(3)).toEqual([["surface.comment", { ...publication, elementId: "day", text: "Rain?" }]])
  expect(comment.changed()).toBe(1)
  const run = await session()
  await run.open()
  const edit = run.row("Run forecast").edit!
  await edit.submit("")
  expect(run.calls).toHaveLength(3)
  expect(run.changed()).toBe(0)
  await edit.submit("RUN")
  expect(run.calls.slice(3)).toEqual([["surface.action", { ...publication, ...action }]])
  expect(run.changed()).toBe(1)
})

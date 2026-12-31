import { expect, test } from "bun:test"
import type { MessagePart, OperationClient, Surface } from "@duck/contracts"
import { Reader } from "./reader"
import { dimensions, type Frame } from "./screen"
import { composeViews } from "./views"
import { loadAlternatives } from "@duck/app/runtime"

const views = composeViews(await loadAlternatives())

const first = { id: "a", name: "First", duckIds: [], fanOutPerSave: 1 }
const second = { ...first, id: "b", name: "Second" }
const current: Surface = { roomId: "a", id: "report", version: 2, renderer: "markdown", title: "Report",
  sourceHash: "current", placement: "tab", ownerDuckId: "duck" }
const pinned = { ...current, version: 1, sourceHash: "original" }
const reference: MessagePart = { type: "data-surface", data: { surfaceId: current.id, version: 1 } }
const hidden: MessagePart = { type: "data-hidden", data: { title: "Details", wraps: [reference] } }

function session(parts: MessagePart[], override?: OperationClient["invoke"]) {
  const calls: string[] = []
  const frames: Frame[] = []
  const reader = new Reader({ async invoke(id, input, signal) {
    calls.push(id)
    const args = input as { roomId: string; version?: number }
    const responses: Record<string, unknown> = {
      "room.list": { rooms: [first, second] },
      "tab.list": { tabs: [{ roomId: "a", type: "markdown", id: "notes", title: "Notes", text: "Confirmed" },
        { roomId: "a", type: "browser", id: "custom", title: "Preview" }] },
      "message.list": { messages: [{ id: "one", author: "you", roomId: "a", at: 100, parts }] },
      "surface.list": { surfaces: [current] },
      "surface.versions": { versions: [pinned, current] },
      "surface.read": { surface: args.version === 1 ? pinned : current, source: `Edition ${args.version}`, elementIds: [] },
    }
    if (override && id === "surface.read") return override(id, input, signal)
    if (!(id in responses)) throw new Error("Unexpected operation")
    return { ok: true, payload: responses[id] }
  } }, views, dimensions(96, 32), frame => frames.push(frame))
  return { reader, calls, frames, text: () => frames.at(-1)!.rows.map(r => r.text).join("\n") }
}

test("an explicit disclosure precedes an exact version read, history and back preserve focus", async () => {
  const { reader, text, calls } = session([hidden])
  await reader.refresh()
  expect(text()).not.toContain("v1")
  await reader.key("e")
  expect(text()).toContain("v1")
  expect(calls).not.toContain("surface.read")
  await reader.key("j")
  await reader.key("return")
  expect(text()).toContain("Edition 1")
  await reader.key("]")
  expect(text()).toContain("Edition 2")
  await reader.key("[")
  expect(text()).toContain("Edition 1")
  await reader.key("escape")
  expect(text()).toContain("v1")
  await reader.key("e")
  expect(text()).not.toContain("v1")
  expect(calls.filter(n => n === "surface.versions")).toHaveLength(1)
  await reader.key("tab")
  expect(text()).toContain("Confirmed")
  expect(text()).toContain("Preview")
  expect(text()).toContain("Available in the browser")
})

test("resizing while inspecting a page or reading help preserves the chosen control on return", async () => {
  const { reader, frames } = session([hidden, { type: "text", text: "Introduction ".repeat(20) }, reference])
  await reader.refresh()
  await reader.key("G")
  expect(frames.at(-1)!.rows.at(-1)?.action?.kind).toBe("inspect")
  for (const [key, width] of [["return", 36], ["?", 120]] as const) {
    await reader.key(key)
    reader.resize(dimensions(width, 24))
    await reader.key("escape")
    const frame = frames.at(-1)!
    expect(frame.section).toBe("Chat")
    expect(frame.rows[frame.focus].action?.kind).toBe("inspect")
  }
})

test("Enter acts only on the focused row and Escape cancels immediately", async () => {
  const wait = Promise.withResolvers<Awaited<ReturnType<OperationClient["invoke"]>>>()
  const { reader, frames, calls, text } = session([{ type: "text", text: "Introduction ".repeat(8) }, reference], () => wait.promise)
  await reader.refresh()
  reader.resize(dimensions(36, 20))
  const frame = frames.at(-1)!
  expect(frame.rows[frame.focus].action?.kind).toBe("inspect")
  await reader.key("g")
  await reader.key("return")
  expect(calls).not.toContain("surface.read")
  await reader.key("G")
  expect(frames.at(-1)!.rows.at(-1)?.action?.kind).toBe("inspect")
  const opening = reader.key("return")
  expect(calls).toContain("surface.read")
  await reader.key("escape")
  expect(frames.at(-1)?.notice).toContain("cancelled")
  await reader.key("tab")
  wait.resolve({ ok: true, payload: { surface: pinned, source: "too late", elementIds: [] } })
  await opening
  expect(frames.at(-1)?.section).toBe("Pages")
  expect(text()).not.toContain("too late")
})

test("a room switch aborts an outstanding read and ignores its late reply", async () => {
  const wait = Promise.withResolvers<Awaited<ReturnType<OperationClient["invoke"]>>>()
  let request: AbortSignal | undefined
  const { reader, text, frames, calls } = session([reference], (_id, _args, signal) => {
    request = signal
    return wait.promise
  })
  await reader.refresh()
  const opening = reader.key("return")
  await reader.key("return")
  expect(calls.filter(id => id === "surface.read")).toHaveLength(1)
  await reader.changeRoom(1)
  expect(request?.aborted).toBe(true)
  wait.resolve({ ok: true, payload: { surface: pinned, source: "stale", elementIds: [] } })
  await opening
  expect(frames.at(-1)?.room?.id).toBe("b")
  expect(text()).not.toContain("stale")
  expect(text()).not.toContain("v1")
  const before = frames.length
  reader.close()
  await reader.key("r")
  expect(frames).toHaveLength(before)
})

test("missing, foreign, wrong-version and draft content never replaces the reader", async () => {
  const { calls, reader } = session([{ type: "data-surface", data: { surfaceId: "foreign", version: 1 } }])
  await reader.refresh()
  await reader.key("return")
  expect(calls).not.toContain("surface.read")
  await Promise.all([current, { ...pinned, roomId: "b" }, { ...pinned, draft: { sourceHash: "draft", at: 200 } }].map(async surface => {
    const { reader, text, frames } = session([reference], async () => ({ ok: true,
      payload: { surface, source: "sensitive", elementIds: [] } }))
    await reader.refresh()
    await reader.key("return")
    expect(text()).not.toContain("sensitive")
    expect(frames.at(-1)?.notice).toContain("unavailable")
  }))
})

test("activity-only polls repaint on start and settlement, including when no answer is posted", async () => {
  const frames: Frame[] = []
  let activity: Frame["activity"] = []
  const reader = new Reader({ async invoke(id) {
    const payloads = {
      "room.list": { rooms: [{ ...first, duckIds: ["ada"] }] },
      "message.list": { messages: [], logEpoch: 1, activity },
      "tab.list": { tabs: [] }, "surface.list": { surfaces: [] },
    }
    return { ok: true, payload: payloads[id as keyof typeof payloads] }
  } }, views, dimensions(80, 24), frame => frames.push(frame))
  await reader.refresh()
  for (const state of ["queued", "running", undefined] as const) {
    activity = state ? [{ duckId: "ada", state }] : []
    await reader.sync()
    expect(frames.at(-1)?.activity).toEqual(activity)
  }
  reader.close()
})

test("a recovered poll clears the warning and a new log epoch replaces old messages", async () => {
  let offline = false
  let logEpoch = 1
  const frames: Frame[] = []
  const reader = new Reader({ async invoke(id, input) {
    if (id === "room.list") return { ok: true, payload: { rooms: [first] } }
    if (id === "tab.list") return { ok: true, payload: { tabs: [] } }
    if (id === "surface.list") return { ok: true, payload: { surfaces: [] } }
    if (offline) throw new Error("offline")
    expect(input).toMatchObject({ roomId: first.id, tail: true })
    const message = { id: String(logEpoch), author: "you", at: 0, roomId: first.id,
      parts: [{ type: "text", text: `epoch ${logEpoch}` }] }
    return { ok: true, payload: { messages: [message], logEpoch } }
  } }, views, dimensions(80, 24), frame => frames.push(frame))
  await reader.refresh()
  offline = true
  await reader.sync()
  expect(frames.at(-1)?.notice).toContain("unavailable")
  offline = false
  await reader.sync()
  expect(frames.at(-1)?.notice).toBe("")
  logEpoch++
  await reader.sync()
  const latest = frames.at(-1)!.rows.map(row => row.text).join("\n")
  expect(latest).toContain("epoch 2")
  expect(latest).not.toContain("epoch 1")
  expect(reader.logEpoch).toBe(2)
  reader.close()
})

test("an explicit reference cycle ends before another request", async () => {
  const { reader, calls, frames } = session([reference], async () => ({ ok: true, payload: {
    surface: { ...pinned, renderer: "json-render" }, elementIds: ["ref"],
    source: { root: "ref", elements: { ref: { type: "surface", props: { surfaceId: current.id, version: 1 } } } },
  } }))
  await reader.refresh()
  await reader.key("return")
  await reader.key("return")
  expect(calls.filter(id => id === "surface.read")).toHaveLength(1)
  expect(frames.at(-1)?.notice).toContain("repeated")
})

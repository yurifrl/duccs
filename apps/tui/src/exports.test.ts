import { expect, test } from "bun:test"
import type { Message, Surface } from "@duck/contracts"
import { exportPanel } from "./exports"

const roomId = "notes"
const page: Surface = { roomId, id: "p", title: "Release", version: 3, renderer: "markdown",
  ownerDuckId: "writer", placement: "tab", sourceHash: "release" }
const message: Message = { id: "m", roomId, at: 1, author: "you", parts: [{ type: "text", text: "Test draft" }] }

async function fixture(options: { empty?: boolean; fail?: boolean } = {}) {
  const writes: unknown[] = []
  const history = {
    conversation: [message, { ...message, roomId: "other", id: "private" }], hasEarlier: true,
    async loadEarlier() { history.hasEarlier = false },
  }
  const panel = exportPanel({ async invoke(name, input) {
    if (name === "surface.list") return { ok: true, payload: { surfaces: [page, { ...page, roomId: "other" },
      { ...page, draft: { sourceHash: "new", at: 1 } }] } }
    if (name === "save.targets") return { ok: true, payload: { targets: options.empty ? [] : [{ id: "md", name: "Notes" }] } }
    if (name !== "save.run") throw new Error("Unexpected operation")
    writes.push(input)
    if (options.fail) throw new Error("private error detail")
    return { ok: true, payload: { path: "release.md" } }
  } }, roomId, history)
  await panel.load(new AbortController().signal)
  const row = (label: string) => panel.rows().find(item => item.text.includes(label))!
  return { panel, writes, row }
}

test("exports use chat history, omit drafts and pin the published version to the selected room", async () => {
  const { panel, writes, row } = await fixture()
  expect(panel.rows()).toHaveLength(3)
  await row("Load earlier").select!()
  expect(panel.rows()).toHaveLength(2)
  await row("Release").select!()
  const edit = row("Notes").edit!
  expect(edit.value).toBe("")
  await edit.submit("")
  expect(row("cancelled")).toBeDefined()
  expect(writes).toEqual([])
  await row("Notes").edit!.submit("SAVE")
  expect(row("Saved to release.md")).toBeDefined()
  await row("Test draft").select!()
  await row("Notes").edit!.submit("SAVE")
  expect(writes).toEqual([
    { roomId, kind: "surface", target: "md", id: page.id, version: page.version },
    { roomId, kind: "message", target: "md", id: message.id },
  ])
})

test("missing targets and unconfirmed saves never silently succeed or expose raw diagnostics", async () => {
  const empty = await fixture({ empty: true })
  expect(empty.panel.rows()[0].text).toContain("No export destinations")
  expect(empty.panel.rows()[0].select).toBeUndefined()
  const { panel, row, writes } = await fixture({ fail: true })
  await row("Test draft").select!()
  await row("Notes").edit!.submit("SAVE")
  expect(row("Save unconfirmed")).toBeDefined()
  expect(JSON.stringify(panel.rows())).not.toContain("private error")
  await panel.key!("backspace", 0)
  expect(row("Test draft").select).toBeDefined()
  expect(writes).toHaveLength(1)
})

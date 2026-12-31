import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createTestRenderer } from "@opentui/core/testing"
import { Preferences } from "./config"
import { mount } from "./index"
import type { Client } from "./request"
import { composeViews } from "./views"

const views = composeViews({ surfaces: [], alternative: () => undefined, diffLine: () => "" })
const room = { id: "test", name: "Review", duckIds: ["notes"], fanOutPerSave: 1 }
const replies = new Map<string, unknown>([
  ["room.list", { rooms: [room] }], ["duck.list", { ducks: [{ id: "notes", name: "Notes" }] }],
  ["message.list", { messages: [], logEpoch: 1 }], ["surface.list", { surfaces: [] }], ["tab.list", { tabs: [] }],
  ["settings.public", { revision: "before", capabilityDefaults: {}, models: [], capabilities: [] }],
])

function messageLines(frame: string) {
  const rows = frame.split("\n")
  return rows.findIndex(row => row.startsWith("╰")) - rows.findIndex(row => row.includes("Message #Review")) - 1
}

test("local preferences change the leader and wide layout immediately without sending the draft or saving host settings", async () => {
  const calls: string[] = []
  const client: Client = { async invoke(name) {
    calls.push(name)
    return { ok: true, payload: replies.get(name) }
  } }
  const dir = await mkdtemp(join(tmpdir(), "ducc-preferences-"))
  const file = join(dir, "config.yaml")
  const setup = await createTestRenderer({ width: 140, height: 32 })
  const keys = setup.mockInput
  const app = mount(setup.renderer, client, () => {}, views, new Preferences(file))
  // Esc decoding and the local save are asynchronous. Wait for the resulting frame.
  async function frame(until = "") {
    let value = ""
    for (let attempt = 0; attempt < 60; attempt++) {
      await Bun.sleep(attempt ? 5 : 0)
      await setup.renderOnce()
      value = setup.captureCharFrame()
      if (value.includes(until)) return value
    }
    expect(value).toContain(until)
    return value
  }
  async function shortcut(leader: string, key: string) {
    keys.pressKey(leader, { ctrl: true })
    await frame("Shortcuts")
    keys.pressKey(key)
  }
  try {
    await app.ready
    const initial = await frame("Message #Review")
    expect(initial).toContain("ROOMS")
    expect(initial).toContain("IN THIS ROOM")
    expect(messageLines(initial)).toBe(2)
    await keys.typeText("Unsent draft")
    await shortcut("d", "4")
    await frame("TUI preferences")
    keys.pressEnter()
    const preferences = await frame("Leader key")
    expect(preferences).toMatch(/Leader key.*Ctrl\+D/)
    expect(preferences).toMatch(/Message box lines.*2/)
    keys.pressEscape()
    await frame("Esc navigate")

    await shortcut("d", ",")
    await frame("Leader key")
    keys.pressEnter()
    expect(await frame()).toMatch(/Leader key.*Ctrl\+G/)
    for (const label of ["Room list", "Context panel", "Message box lines"]) {
      keys.pressArrow("down")
      expect(await frame()).toContain(label)
      keys.pressEnter()
      await frame()
    }
    expect(await frame()).toMatch(/Message box lines.*3/)
    expect(await Bun.file(file).exists()).toBe(false)
    keys.pressKey("s")
    await frame("Saved config.yaml · Ctrl+G shortcuts")
    const saved = { leader: "Ctrl+G", showRooms: false, showContext: false, composerLines: 3 } as const
    expect(Bun.YAML.parse(await Bun.file(file).text())).toEqual({ tui: saved })
    expect(new Preferences(file).current).toEqual(saved)
    keys.pressEscape()
    const updated = await frame("Esc navigate")
    expect(updated).toContain("Ctrl+G shortcuts")
    expect(updated).not.toContain("ROOMS")
    expect(updated).not.toContain("IN THIS ROOM")
    expect(messageLines(updated)).toBe(3)
    expect(updated).toContain("Unsent draft")

    keys.pressKey("d", { ctrl: true })
    expect(await frame()).not.toContain("Shortcuts")
    await keys.typeText("4")
    await frame("Unsent draft4")
    await shortcut("g", ",")
    expect(await frame("Leader key")).toMatch(/Leader key.*Ctrl\+G/)
    keys.pressEscape()
    expect(await frame("Esc navigate")).toContain("Unsent draft4")
    keys.pressKey("\x1bOP") // F1 in SS3 encoding
    await frame("Command palette")
    keys.pressEscape()
    expect(await frame("Esc navigate")).toContain("Unsent draft4")
    expect(calls).not.toContain("settings.update")
    expect(calls).not.toContain("message.post")
  } finally {
    app.dispose()
    await setup.dispose()
    await rm(dir, { recursive: true, force: true })
  }
})

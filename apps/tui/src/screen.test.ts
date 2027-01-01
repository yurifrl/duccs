import { expect, test } from "bun:test"
import { createTestRenderer } from "@opentui/core/testing"
import { loadAlternatives } from "@duck/app/runtime"
import type { OperationClient } from "@duck/contracts"
import { fit, wrap } from "./cells"
import { mount } from "./index"
import { dimensions, paper, screen } from "./screen"
import { fileURLToPath } from "node:url"
import { composeViews } from "./views"

const views = composeViews(await loadAlternatives())

test("keyboard disclosure, reflow, an unavailable page list and teardown in an OpenTUI frame", async () => {
  const room = { id: "test", name: "Reading", duckIds: ["syntax"], fanOutPerSave: 1 }
  const message = {
    id: "one", at: 0, author: "syntax", roomId: room.id,
    parts: [
      { type: "text", text: "A question about an item" },
      { type: "data-hidden", data: { title: "Cost", wraps: [{ type: "text", text: "reads per item" }] } },
    ],
  }
  const replies = new Map<string, unknown>([
    ["room.list", { rooms: [room] }], ["message.list", { messages: [message] }], ["tab.list", { tabs: [] }],
  ])
  const calls: string[] = []
  const client: Pick<OperationClient, "invoke"> = {
    async invoke(id) {
      calls.push(id)
      if (id === "surface.list") throw new Error("internal details")
      return { ok: true, payload: replies.get(id) }
    },
  }
  const setup = await createTestRenderer({ width: 122, height: 20, backgroundColor: paper })
  let exits = 0
  const app = mount(setup.renderer, client, () => { exits++ }, views)
  const frame = async () => {
    await setup.renderOnce()
    return setup.captureCharFrame()
  }
  try {
    await app.ready
    const wide = await frame()
    expect(wide).toContain("IN THIS ROOM")
    expect(wide).toContain("Cost")
    expect(wide).not.toContain("reads per item")
    setup.mockInput.pressEnter()
    expect((await frame()).match(/reads per item/g)).toHaveLength(1)
    setup.resize(70, 16)
    const small = await frame()
    expect(small).not.toContain("ROOMS")
    expect(small).toContain("reads per item")
    setup.mockInput.pressKey("e")
    expect(await frame()).not.toContain("reads per item")
    setup.mockInput.pressTab()
    const pages = await frame()
    expect(pages).toContain("Some pages unavailable")
    expect(pages).not.toContain("internal details")
    setup.resize(30, 8)
    expect(await frame()).toContain("Resize")
    setup.mockInput.pressKey("q")
    expect(exits).toBe(1)
    expect(calls.sort()).toEqual(["duck.list", "message.list", "room.list", "surface.list", "tab.list"])
  } finally {
    app.dispose()
    setup.mockInput.pressKey("q")
    await setup.dispose()
  }
  expect(exits).toBe(1)
})

test("cell wrapping preserves wide and combining graphemes across narrow and wide viewports", () => {
  const text = "日本語 e\u0301 👩‍💻 ".repeat(30)
  for (const size of [4, 28, 61, 104]) {
    const lines = [...wrap(text, size)]
    expect(lines.join("")).toBe(text)
    expect(lines.every(line => Bun.stringWidth(line) <= size)).toBe(true)
    expect(lines.some(line => /^(?:\u0301|\u200d|💻)/u.test(line))).toBe(false)
    expect(Bun.stringWidth(fit(text, size))).toBe(size)
  }
})

test("monochrome retains selection and meaningful labels without assigning colors", () => {
  const room = { id: "r", name: "Room", duckIds: [], fanOutPerSave: 1 }
  const { chunks } = screen({
    rooms: [room], room, section: "Chat", top: 0, focus: 0, pageNames: [],
    count: "1 message", hints: "? keys", notice: "", rows: [{ text: "Warning", tone: "warning" }],
  }, dimensions(96, 16), room => `#${room.name}`, true)
  expect(chunks.every(chunk => !chunk.fg && !chunk.bg)).toBe(true)
  const output = chunks.map(chunk => chunk.text).join("")
  expect(output).toContain("  #Room ")
  expect(output).toContain("› #Room")
  expect(output).toContain("› Warning")
})

test("redirected output refuses interactive startup before opening a session", async () => {
  const command = Bun.spawn([process.execPath, "scripts/ducc.ts", "tui"], {
    cwd: fileURLToPath(new URL("../../../", import.meta.url)),
    stdin: "ignore", stdout: "pipe", stderr: "pipe",
  })
  const [code, stdout, stderr] = await Promise.all([command.exited, command.stdout.text(), command.stderr.text()])
  expect(code).not.toBe(0)
  expect(stderr).toContain("requires an interactive terminal")
  expect(stdout).toBe("")
})

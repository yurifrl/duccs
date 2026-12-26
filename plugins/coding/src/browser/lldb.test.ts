import { expect, test } from "bun:test"
import { launch, memoryData } from "./lldb"
import type { BrowserBuild } from "./provider"

const base = new URL("http://127.0.0.1/coding/")
const input = { id: "empty", entry: "main.c", files: [{ path: "main.c", content: "" }], language: "c" } as const
const failed: BrowserBuild = { input, id: "failed", debug: true, success: false }

test("an explicit unreadable tail is a gap, not a fabricated byte", () => {
  const address = "0xFFFC4"
  expect(memoryData({ address, data: "RFU=", unreadableBytes: 2 }, 4)).toEqual([68, 85, null, null])
  expect(memoryData({ address, unreadableBytes: 2 }, 2)).toEqual([null, null])
  expect(() => memoryData({ address, data: "REFU" }, 4)).toThrow("Incomplete")
  expect(() => memoryData({ address, unreadableBytes: 5 }, 4)).toThrow("Invalid")
})

test("a cancelled launch cannot create workers or revive the session", async () => {
  const signal = AbortSignal.abort(new Error("closed"))
  await expect(launch(base, failed, { name: "main" }, signal)).rejects.toThrow("closed")
})

test("debug rejects missing compilation evidence and invalid requests before fetching any assets", async () => {
  const signal = new AbortController().signal
  const points = [{ name: " " }, { path: "main.c", line: 0 }, { path: "main.c", line: 1.25 }]
  await Promise.all(points.map(point => expect(launch(base, failed, point, signal)).rejects.toThrow("Invalid breakpoint")))
  await expect(launch(base, failed, { name: "main" }, signal)).rejects.toThrow("DWARF")
})

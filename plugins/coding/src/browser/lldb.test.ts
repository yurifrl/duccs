import { expect, test } from "bun:test"
import { launch, memoryData, targetEvent } from "./lldb"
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

const procExit = {
  kind: "stopped", threadId: 7, id: "stop", reason: "exception", description: "Exception: wasi proc exit",
} as const
const exit = { kind: "exited", exitCode: 3, stdout: "done\n", stderr: "note" } as const

test("WASI proc_exit resumes the stopped thread once and uses the target worker's status and streams", async () => {
  const resumed: number[] = []
  const signal = new AbortController().signal
  const outcome = await targetEvent(Promise.resolve(procExit), signal, async thread => {
    resumed.push(thread)
    return exit
  })
  expect(outcome).toBe(exit)
  expect(resumed).toEqual([procExit.threadId])
})

test("real traps, user breakpoints and ordinary exits remain observable without an extra continue", async () => {
  const signal = new AbortController().signal
  for (const event of [exit, { ...procExit, reason: "breakpoint" }, { ...procExit, description: "Exception: unreachable" },
    { ...procExit, description: procExit.description + " fixture" }]) {
    expect(await targetEvent(Promise.resolve(event), signal, async () => { throw new Error("Unexpected resume") })).toBe(event)
  }
})

test("the exit transition honors cancellation and keeps a subsequent failure visible", async () => {
  const control = new AbortController()
  const observed = Promise.resolve(procExit)
  const failed = new Error("Target closed")
  await expect(targetEvent(observed, control.signal, async () => failed)).rejects.toBe(failed)
  const timeout = new Error("Debug command timed out")
  await expect(targetEvent(observed, control.signal, async () => {
    control.abort(timeout)
    return exit
  })).rejects.toBe(timeout)
  await expect(targetEvent(observed, control.signal, async () => { throw new Error("Unexpected resume") }))
    .rejects.toBe(timeout)
})

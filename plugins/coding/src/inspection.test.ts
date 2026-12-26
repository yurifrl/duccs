import { expect, test } from "bun:test"
import { CODING_LIMITS } from "@duck/contracts"
import type { BrowserJobs } from "./browser/jobs"
import type { DebugSession } from "./browser/provider"
import { metric } from "./browser/reports/values"
import { type DebugStop, framesOf, type Launched } from "./debug"
import { heapPage, metricKey, type HeapEvidence } from "./heap"
import { completedPage, hex, memoryPage } from "./memory"
import { type Evidence, queryEvidence } from "./queries"

test("only the captured run, range and bytes reach a memory query, including a nonzero offset", async () => {
  const memory = { runId: "abc", buffer: Uint8Array.of(0, 68, 85, 67, 67, 8).buffer, capturedAt: 12345 }
  const page = completedPage(memory, 1, 4)
  expect(hex(page.bytes)).toBe("44 55 43 43")
  expect(page.capturedAt).toBe(12345)
  new Uint8Array(memory.buffer).fill(0)
  expect(page.bytes).toEqual([68, 85, 67, 67])
  const expected = {
    fileId: "id", inputId: "input", revision: "a".repeat(64), path: "hello.c",
    range: { from: 0, to: 1 }, runId: "abc", runMemory: { offset: 1, count: 4 },
  }
  const shared: Evidence = {
    expected, memory: page,
    project: {
      id: expected.inputId, language: "c", entry: expected.path, bytes: 1,
      files: [{ path: expected.path, content: "c" }],
      sources: [{ path: expected.path, fileId: expected.fileId, revision: expected.revision }],
    },
  }
  const read = (offset: number, count: number) => queryEvidence({} as BrowserJobs, shared, "memory",
    { memoryReference: "linear", offset, count }, new AbortController().signal)
  expect(await read(2, 2)).toEqual({ bytes: [85, 67] })
  await expect(read(0, 1)).rejects.toMatchObject({ code: "unavailable" })
  await expect(read(4, 2)).rejects.toMatchObject({ code: "unavailable" })
  await expect(read(1, CODING_LIMITS.memoryBytes + 1)).rejects.toMatchObject({ code: "invalid" })
  expected.runId = "another"
  await expect(read(1, 4)).rejects.toMatchObject({ code: "unavailable" })
})

test("memory page bounds apply at both ends, gaps stay distinct from zero, a resumed read is stale", async () => {
  const memory = { runId: "1", buffer: new ArrayBuffer(CODING_LIMITS.memoryBytes), capturedAt: 1 }
  expect(completedPage(memory, 0, CODING_LIMITS.memoryBytes).bytes.length).toBe(CODING_LIMITS.memoryBytes)
  for (const [offset, count] of [[0, 0], [-1, 1], [0.5, 1], [1, CODING_LIMITS.memoryBytes], [0, CODING_LIMITS.memoryBytes + 1]]) {
    expect(() => completedPage(memory, offset, count)).toThrow("outside")
  }
  expect(hex([0, 15, null, 255])).toBe("00 0f ?? ff")
  const pending = Promise.withResolvers<number[]>()
  const state = { kind: "stopped", id: "first" }
  const session = { state, readMemory: () => pending.promise } as unknown as DebugSession
  const page = memoryPage(session, "first", "0x10", 0, 2)
  state.id = "next"
  pending.resolve([1, 2])
  await expect(page).rejects.toMatchObject({ code: "stale" })
})

test("a debugger path remapped from the Rust compiler is linked exactly once", () => {
  const path = "src/main.rs"
  const launch = { build: { input: { files: [{ path }] }, artifact: { sourcePaths: { [path]: "main.rs" } } } } as unknown as Launched
  const stop = { frames: [
    { id: 1, name: "local", line: 4, source: { path: "/workspace/src/main.rs" } },
    { id: 2, name: "external", line: 9, source: { path: "/other/src/main.rs" } },
  ] } as DebugStop
  expect(framesOf(launch, stop)).toEqual([
    { id: 1, name: "local", line: 4, path },
    { id: 2, name: "external", line: 9 },
  ])
})

test("heap pages use the decoder's numeric source ordering and a single recorded snapshot", () => {
  const sites = [10, 2, 3].map((n) => ({ frames: ["a (x.c:" + n + ")"], value: 40 }))
  const snapshots = [0, 1].map((index) => ({
    ...metric("Live heap", "bytes", index === 0 ? sites : []),
    snapshot: { index, time: 1, unit: "B", peak: index === 0 },
  }))
  const heap: HeapEvidence = {
    workload: "unknown", coverage: "recorded sites", provenance: "imported",
    report: { id: "profile", format: "massif", metrics: snapshots, errors: [] },
  }
  expect(heapPage(heap, metricKey(snapshots[0]), 0, 2).stacks).toEqual([sites[1], sites[2]])
  expect(heapPage(heap, metricKey(snapshots[0]), 2, 1).stacks).toEqual([sites[0]])
  expect(heapPage(heap, metricKey(snapshots[1])).total).toBe(0)
  expect(() => heapPage(heap, "other")).toThrow("No samples")
  expect(() => heapPage({ ...heap, report: { ...heap.report, empty: true } }, metricKey(snapshots[0]))).toThrow("No samples")
})

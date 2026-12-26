import { expect, test } from "bun:test"
import { CODING_LIMITS } from "@duck/contracts"

import { Runs } from "./builds"
import type { BrowserJobs } from "./browser/jobs"
import type { BrowserBuild } from "./browser/provider"
import type { CapturedProject } from "./browser/project"
import type { ProgramResult } from "./browser/run"
import type { BuildResult } from "./queries"

const input: CapturedProject = {
  id: "source", language: "c", entry: "main.c", bytes: 1,
  files: [{ path: "main.c", content: "c" }], sources: [{ path: "main.c", fileId: "file", revision: "v1" }],
}

function setup(jobs: Partial<BrowserJobs>) {
  const stops: BuildResult[] = []
  const checked: string[] = []
  const runs = new Runs(jobs as BrowserJobs, async () => input, () => {},
    (source) => checked.push(source.id), (_, output) => stops.push(output))
  return { runs, stops, checked }
}

test("cancelling while the compiler finishes cannot replace output or run an artifact", async () => {
  const work = Promise.withResolvers<BrowserBuild>()
  const started = Promise.withResolvers<void>()
  const { runs, stops, checked } = setup({ build: () => { started.resolve(); return work.promise } })
  const job = runs.start("Run")
  await started.promise
  runs.cancel()
  work.resolve({ id: "old", success: true, input, debug: false })
  await job
  expect(runs.status).toBe("Cancelled")
  expect(runs.output).toBeUndefined()
  expect(stops).toEqual([])
  expect(checked).toEqual([])
})

test("only an explicitly selected page is retained outside a run. A trap has no invented exit status", async () => {
  const result: ProgramResult = { memory: Uint8Array.of(1, 2, 3, 4).buffer,
    capturedAt: 100, exitCode: null, stdout: "", stderr: "unreachable", trap: [] }
  const { runs, stops } = setup({
    async build() { return { id: "build", success: true, input, debug: false } },
    async execute() { return result },
  })
  await runs.start("Run")
  expect(runs.status).toBe("Runtime trap")
  expect(stops[0].run?.exitCode).toBeNull()
  expect(stops[0].run).not.toHaveProperty("memory")
  expect(runs.memory).toBeUndefined()
  runs.readCompleted(1, 2)
  const page = runs.memory
  expect(page?.bytes).toEqual([2, 3])
  expect(page?.runId).toBe(stops[0].run?.id)
  await runs.start("Build")
  expect(runs.completed).toBeUndefined()
  expect(runs.memory).toBe(page)
  await runs.close()
})

const success = async (): Promise<BrowserBuild> => ({ id: "compiled", success: true, input, debug: false })
const empty: ProgramResult = { stdout: "", stderr: "", exitCode: 0, capturedAt: 1 }

test("one build serves independent cases and only the selected rerun gets a new result", async () => {
  let builds = 0
  const launches: string[] = []
  const { runs, stops, checked } = setup({
    async build(_, debug) {
      expect(debug).toBe(false)
      return { ...await success(), id: String(++builds) }
    },
    async execute(build, _, invocation) {
      if (!invocation) throw new Error("Missing test input")
      expect(Object.keys(invocation).sort()).toEqual(["args", "stdin"])
      launches.push(build.id)
      const [stderr] = invocation.args
      return { ...empty, stdout: invocation.stdin, stderr, exitCode: 7, memory: new ArrayBuffer(10) }
    },
  })
  const a = runs.tests[0], b = runs.addTest()
  const args = ["literal * $x"]
  runs.updateTest(a.id, { stdin: "a\n", args, stdout: "a\n", stderr: args[0], exitCode: 7 })
  args[0] = "modified"
  runs.updateTest(b.id, { stdin: "b", args: ["err"], stdout: "b\n", stderr: "err", exitCode: 7 })
  await runs.runTests()
  expect(launches).toEqual(["1", "1"])
  const first = runs.testResults.get(a.id)
  expect(first).toMatchObject({ inputId: input.id, buildId: "1", status: "passed", stderr: "literal * $x" })
  expect(first).not.toHaveProperty("memory")
  expect(runs.testResults.get(b.id)).toMatchObject({ status: "failed", error: "Mismatch in stdout", stdout: "b" })
  runs.updateTest(b.id, { stdout: "b" })
  expect(runs.testResults.has(b.id)).toBe(false)
  await runs.runTests(b.id)
  expect(runs.testResults.get(b.id)).toMatchObject({ status: "passed", buildId: "2" })
  expect(runs.testResults.get(a.id)).toBe(first)
  expect(launches).toEqual(["1", "1", "2"])
  expect(runs.output).toBeUndefined()
  expect(runs.completed).toBeUndefined()
  expect(runs.memory).toBeUndefined()
  expect(checked).toEqual([input.id, input.id])
  expect(stops).toEqual([])
})

test("a late completion cannot restore edited or deleted cases or replace prior run evidence", async () => {
  const started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>()
  let count = 0
  const { runs, stops } = setup({
    build: success,
    async execute(_, __, invocation) {
      if (!invocation) return { ...empty, stdout: "ordinary", memory: new ArrayBuffer(2) }
      if (++count === 2) started.resolve()
      await finish.promise
      return { ...empty, stdout: "private" }
    },
  })
  await runs.start("Run")
  const output = runs.output, page = runs.completed
  const a = runs.tests[0], b = runs.addTest()
  const running = runs.runTests()
  await started.promise
  runs.updateTest(a.id, { stdin: "new" })
  runs.removeTest(b.id)
  await Promise.all([runs.runTests(), runs.start("Run")])
  expect(runs.task?.name).toBe("Tests")
  finish.resolve()
  await running
  expect(runs.testResults.size).toBe(0)
  expect(runs.tests.map(item => item.stdin)).toEqual(["new"])
  expect(runs.output).toBe(output)
  expect(runs.completed).toBe(page)
  expect(stops).toHaveLength(1)
  expect(count).toBe(2)
  await runs.close()
  expect(runs.tests).toEqual([])
})

test("cancelling a suite stops queued and active work and accepts no late output", async () => {
  const started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>()
  const signals: AbortSignal[] = []
  const { runs } = setup({
    build: success,
    async execute(_, signal) {
      signals.push(signal)
      started.resolve()
      await finish.promise
      return empty
    },
  })
  for (let n = 0; n < CODING_LIMITS.workers; ++n) runs.addTest()
  const running = runs.runTests()
  await started.promise
  expect(signals.length).toBeGreaterThan(1)
  expect(signals.length).toBeLessThanOrEqual(CODING_LIMITS.workers)
  expect([...runs.testResults.values()].some(item => item.status === "queued")).toBe(true)
  runs.cancel()
  finish.resolve()
  await running
  expect(runs.status).toBe("Cancelled")
  expect(signals.every(signal => signal.aborted)).toBe(true)
  expect(runs.testResults.size).toEqual(runs.tests.length)
  for (const item of runs.testResults.values()) expect(item).toEqual({
    status: "cancelled", inputId: input.id, buildId: "compiled",
  })
})

test("cancel during compilation, invalid cases and a failed build cannot launch a guest", async () => {
  let builds = 0, executions = 0
  const started = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>()
  const { runs } = setup({
    async build() {
      builds++
      started.resolve()
      await finish.promise
      return { ...await success(), success: false, stderr: "compile error" }
    },
    async execute() { executions++; return empty },
  })
  const first = runs.tests[0]
  runs.updateTest(first.id, { args: ["\0"] })
  await runs.runTests()
  expect(builds).toBe(0)
  expect(runs.testResults.get(first.id)?.error).toContain("NUL")
  const second = runs.addTest()
  const pending = runs.runTests()
  await started.promise
  runs.cancel()
  finish.resolve()
  await pending
  expect(runs.testResults.get(second.id)?.status).toBe("cancelled")
  await runs.runTests()
  expect(runs.testResults.get(first.id)?.error).toContain("NUL")
  expect(runs.testResults.get(second.id)).toMatchObject({ status: "error", error: "compile error" })
  expect(runs.status).toBe("Compilation failed")
  runs.removeTest(second.id)
  await runs.runTests(second.id)
  expect(builds).toBe(2)
  expect(executions).toBe(0)
})

test("a worker timeout or trap affects its own case, leaving the rest runnable", async () => {
  const { runs } = setup({
    build: success,
    async execute(_, __, invocation) {
      if (invocation?.stdin === "timeout") throw new DOMException("deadline", "TimeoutError")
      if (invocation?.stdin === "trap") return { ...empty, stderr: "partial", exitCode: null, trap: [] }
      return empty
    },
  })
  const [good] = runs.tests
  const timeout = runs.addTest(), trap = runs.addTest()
  runs.updateTest(timeout.id, { stdin: "timeout" })
  runs.updateTest(trap.id, { stdin: "trap" })
  await runs.runTests()
  expect(runs.testResults.get(good.id)?.status).toBe("passed")
  expect(runs.testResults.get(timeout.id)?.error).toBe("Program timed out.")
  expect(runs.testResults.get(trap.id)).toMatchObject({ status: "error", stderr: "partial", exitCode: null })
  expect(runs.error).toBeUndefined()
})

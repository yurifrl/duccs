import { expect, test } from "bun:test"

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

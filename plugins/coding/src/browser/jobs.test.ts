import { expect, test } from "bun:test"
import { CODING_LIMITS, codingOperations } from "@duck/contracts"
import { GlobalRegistrator } from "@happy-dom/global-registrator"

import { createWorkerPool } from "../leases"
import { browserJobs } from "./jobs"
import type { BrowserInput } from "./project"

test("cancelling a build behind a blocked language lease does not wait for or replace that lease", async () => {
  await GlobalRegistrator.register({ url: "http://localhost/" })
  const lifetime = new AbortController(), suite = new AbortController()
  const pool = createWorkerPool()
  const occupied = Array.from({ length: CODING_LIMITS.processWorkers }, (_, i) => String(i))
  const requested = Promise.withResolvers<void>()
  const jobs = browserJobs({
    async invoke(name, args, signal) {
      if (name !== "coding.lease" || !signal) throw new Error("Unexpected request")
      const { attachmentId, worker } = codingOperations[name].input.parse(args)
      requested.resolve()
      const leaseId = await pool.acquire("local", attachmentId, worker, signal)
      return { ok: true, payload: { leaseId } }
    },
  }, "project", lifetime.signal)
  const input: BrowserInput = { id: "v1", entry: "main.c", language: "c", files: [{ path: "main.c", content: "" }] }
  try {
    await Promise.all(occupied.map(id => pool.acquire(id, id, "run", lifetime.signal)))
    const language = jobs.language(input, "hover", { line: 0, character: 0 }, lifetime.signal).catch(error => error)
    await requested.promise
    const build = jobs.build(input, false, suite.signal).catch(error => error)
    suite.abort()
    expect(await Promise.race([build, Bun.sleep(0)])).toBe(suite.signal.reason)
    expect(pool.size()).toEqual({ active: occupied.length, waiting: 1 })
    lifetime.abort()
    expect(await language).toMatchObject({ code: "cancelled" })
  } finally {
    lifetime.abort()
    await jobs.dispose()
    occupied.forEach(id => pool.detach(id))
    await GlobalRegistrator.unregister()
  }
  expect(pool.size()).toEqual({ active: 0, waiting: 0 })
})

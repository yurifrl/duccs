import {
  CODING_LIMITS, type CodingInput, type CodingOperation, type CodingResult, type CodingWorker,
  codingOperations, CommandError, type WorkspaceView,
} from "@duck/contracts"

import { createBrowserProvider, type BrowserBuild, type BrowserInput, type Breakpoint } from "./provider"
import { readReport } from "./reports"
import type { ProgramInput } from "./run"
import type { Method, Position } from "../language"

/** Validate even a successful reply. Older hosts can return a different result shape. */
export async function call<K extends CodingOperation>(
  view: Pick<WorkspaceView, "invoke">, id: K, input: CodingInput<K>, signal?: AbortSignal,
): Promise<CodingResult<K>> {
  const result = await view.invoke(id, input, signal)
  if (!result.ok) throw new CommandError(result.error.code, result.error.message)
  const parsed = codingOperations[id].output.safeParse(result.payload)
  if (!parsed.success) throw new CommandError("invalid", "Unexpected coding response.")
  return parsed.data as CodingResult<K>
}

export type BrowserJobs = ReturnType<typeof browserJobs>

/** Leases span actual worker lifetimes. A warm language service and a paused debugger keep their slots. */
export function browserJobs(view: Pick<WorkspaceView, "invoke">, attachmentId: string, lifetime: AbortSignal) {
  const base = new URL("./coding/", document.baseURI)
  const tools = createBrowserProvider(base)
  let server: Promise<() => Promise<void>> | undefined

  // The host keeps only the newest pending request for an attachment. Await the
  // grant before requesting the next slot, then let the workers run concurrently.
  let acquiring = Promise.resolve()
  async function lease(worker: CodingWorker, signal: AbortSignal) {
    signal.throwIfAborted()
    const grant = Promise.withResolvers<CodingResult<"coding.lease">>()
    // While an earlier request waits on the host, this caller can still cancel
    // immediately. Once submitted, the host and the release below own the race.
    const cancel = () => grant.reject(signal.reason)
    signal.addEventListener("abort", cancel, { once: true })
    acquiring = acquiring.then(async () => {
      signal.removeEventListener("abort", cancel)
      if (signal.aborted) return
      await call(view, "coding.lease", { attachmentId, worker }, signal).then(grant.resolve, grant.reject)
    })
    const { leaseId } = await grant.promise
    let held = true
    const release = async () => {
      if (!held) return
      held = false
      await call(view, "coding.releaseWorker", { leaseId }).catch(() => {})
    }
    if (signal.aborted) {
      await release()
      signal.throwIfAborted()
    }
    return release
  }

  async function run<T>(worker: CodingWorker, signal: AbortSignal, job: (stop: AbortSignal) => Promise<T>) {
    const active = AbortSignal.any([lifetime, signal])
    const release = await lease(worker, active)
    try {
      const value = await job(active)
      active.throwIfAborted()
      return value
    } finally {
      await release()
    }
  }

  async function language(input: BrowserInput, method: Method, position: Position, signal: AbortSignal) {
    signal.throwIfAborted()
    server ??= lease("language", lifetime).catch((failure) => {
      server = undefined
      throw failure
    })
    await server
    signal.throwIfAborted()
    lifetime.throwIfAborted()
    const active = AbortSignal.any([lifetime, signal, AbortSignal.timeout(CODING_LIMITS.semanticMs)])
    return tools.language(input, method, position, active)
  }

  async function debug(build: BrowserBuild, point: Breakpoint, signal: AbortSignal) {
    const active = AbortSignal.any([lifetime, signal])
    const release = await lease("debug", active)
    try {
      const session = await tools.debug(build, point, active)
      const close = async () => {
        try { await session.dispose() } finally { await release() }
      }
      return { session, build, close }
    } catch (error) {
      await release()
      throw error
    }
  }

  async function dispose() {
    try { await tools.dispose() } finally {
      const release = await server?.catch(() => undefined)
      await release?.()
    }
  }
  return {
    language, debug, dispose,
    check: (input: BrowserInput, signal: AbortSignal) => run("build", signal, (stop) => tools.check(input, stop)),
    build: (input: BrowserInput, debug: boolean, signal: AbortSignal) =>
      run("build", signal, (stop) => tools.build(input, debug, stop)),
    execute: (build: BrowserBuild, signal: AbortSignal, input?: ProgramInput) =>
      run("run", signal, (stop) => tools.run(build, stop, input)),
    profile: (build: BrowserBuild, rate: number, signal: AbortSignal) =>
      run("run", signal, (stop) => tools.profile(build, rate, stop)),
    report: (bytes: Uint8Array, signal: AbortSignal) => run("report", signal, (stop) => readReport(bytes, "auto", stop, base)),
  }
}

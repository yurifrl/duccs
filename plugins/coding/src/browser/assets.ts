import { CODING_LIMITS } from "@duck/contracts/limits"
import { supportsJspi } from "@wasm-idle/core/jspi"

export const guestLimits = {
  maxWasmMemoryBytes: CODING_LIMITS.guestMemoryBytes, maxOutputBytes: CODING_LIMITS.runOutputBytes,
}

export function localBase(base: URL) {
  if (base.origin !== location.origin || !base.pathname.endsWith("/") || base.search || base.hash || base.username || base.password)
    throw new Error("Expected the installed browser tool directory")
  return base
}

export function requireDebugSupport() {
  if (!supportsJspi()) throw new Error("This browser lacks WebAssembly JavaScript Promise Integration")
}

const timeouts = {
  build: CODING_LIMITS.buildMs, run: CODING_LIMITS.runMs, allocations: CODING_LIMITS.runMs, report: CODING_LIMITS.reportMs,
}
type JobName = keyof typeof timeouts

export function worker(base: URL, name: JobName | "clangd" | "lldb" | "target" | "zig" | "zls") {
  return new Worker(new URL(name + ".worker.js", localBase(base)), { type: "module", name: "coding-" + name })
}

export interface JobReply<T> {
  result?: T
  error?: string
}

export function executeJob<T>(base: URL, name: JobName, job: unknown, signal: AbortSignal) {
  signal.throwIfAborted()
  const instance = worker(base, name)
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(timeouts[name])])
  return new Promise<T>((resolve, reject) => {
    deadline.onabort = () => reject(deadline.reason)
    instance.onerror = error => reject(new Error(error.message || `${name} worker failed`))
    instance.onmessageerror = () => reject(new Error("Invalid worker message"))
    instance.onmessage = ({ data }: MessageEvent<JobReply<T>>) =>
      data.result === undefined ? reject(new Error(data.error || "Worker returned no result")) : resolve(data.result)
    instance.postMessage(job)
  }).finally(() => {
    deadline.onabort = null
    instance.terminate()
  })
}

export function handleJob<T, R>(run: (job: T) => Promise<R>) {
  globalThis.onmessage = async ({ data }: MessageEvent<T>) => {
    try {
      globalThis.postMessage({ result: await run(data) } satisfies JobReply<R>)
    } catch (error) {
      globalThis.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies JobReply<R>)
    }
  }
}

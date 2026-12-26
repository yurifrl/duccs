import { WASI } from "@bjorn3/browser_wasi_shim"
import { createBrowserWasiHost, type BrowserExecutionResult } from "@wasm-idle/llvm-core/clang"
import { WMProf } from "wasm-memprof"
import { Profile, StringTable } from "pprof-format"
import { guestLimits } from "./assets"
import { boundedModule } from "./memory-limit"
import { checkReportSize } from "./reports"
import { streams, validateImports } from "./wasi"

export interface ProfileJob {
  bytes: Uint8Array | ArrayBuffer
  sampleRate: number
}

export interface ProfileResult {
  bytes: Uint8Array
  sampleRate: number
  allocators: string[]
  output: BrowserExecutionResult
  capturedAt: number
}

/** Every invocation runs in a fresh profiling worker. The fixture alone provides observation imports. */
export async function collect(job: ProfileJob, imports?: (snapshot: () => Uint8Array) => WebAssembly.Imports): Promise<ProfileResult> {
  if (typeof Error.captureStackTrace !== "function") throw new Error("Allocation profiling requires V8 stack capture")
  if (!Number.isSafeInteger(job.sampleRate) || job.sampleRate < 1) throw new Error("Invalid allocation sample rate")
  const bytes = boundedModule(job.bytes)
  const host = createBrowserWasiHost(guestLimits)
  streams(host)
  const wasi = new WASI(host.args, host.envEntries, host.fds)
  function capture() {
    // The profiler runs inside this worker. Remove its V8 frames and the local URL
    // from its own pprof tables before the snapshot leaves the worker.
    const bytes = profiler.toPprof()
    checkReportSize(bytes)
    const profile = Profile.decode(bytes)
    const strings = new StringTable()
    profile.stringTable.strings.forEach((text, index) => {
      const value = text === location.href ? "[allocation worker]" : text
      if (Number(strings.dedup(value)) !== index) throw new Error("Invalid profiler string table")
    })
    const worker = profile.stringTable.strings.indexOf(location.href)
    profile.stringTable = strings
    profile.function = profile.function.filter(fn => Number(fn.filename) !== worker)
    const functions = new Set(profile.function.map(fn => fn.id))
    profile.location = profile.location.filter(site => site.line.every(line => functions.has(line.functionId)))
    const locations = new Set(profile.location.map(site => site.id))
    for (const sample of profile.sample) sample.locationId = sample.locationId.filter(id => locations.has(id))
    return profile.encode()
  }
  const extra = imports?.(capture)
  validateImports(await WebAssembly.compile(bytes), extra)
  const profiled = WMProf.wrap(WebAssembly, { useWorker: false, sampleRate: job.sampleRate })
  const module = await profiled.compile(bytes)
  const allocators = WebAssembly.Module.imports(module)
    .filter(item => item.module === "wmprof" && item.name.startsWith("posthook_"))
    .map(item => item.name.slice("posthook_".length))
  if (!allocators.length) throw new Error("No recognized allocator symbols in this build")
  // WMProf 0.1.5 treats the POSIX status code as the returned pointer. The
  // allocator fixture measures the error independently of the application.
  if (!imports && allocators.some(name => name === "posix_memalign" || name === "dlposix_memalign"))
    throw new Error("posix_memalign cannot be measured reliably with this profiler")
  const instance = await profiled.instantiate(module, { ...extra, wasi_snapshot_preview1: wasi.wasiImport })
  const profiler = WMProf.get(instance)
  const exitCode = wasi.start(instance as Parameters<WASI["start"]>[0])
  return {
    capturedAt: Date.now(), sampleRate: job.sampleRate, allocators, bytes: capture(),
    output: { exitCode, stdout: host.stdout.getText(), stderr: host.stderr.getText() },
  }
}

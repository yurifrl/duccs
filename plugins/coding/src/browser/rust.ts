import { requireDebugSupport } from "./assets"
import { type BuildJob, type Compilation, type DebugDescriptor, receipts, tools } from "./compilers"
import { project } from "./project"

export const rustTarget = "wasm32-wasip1"

interface RustOutput extends Omit<Compilation, "artifact"> {
  artifact?: { wasm: Uint8Array; targetTriple: string; format: string; debug?: DebugDescriptor }
}

type RustCompile = (options: {
  code: string
  targetTriple: typeof rustTarget
  edition: "2021"
  crateType: "bin"
  debugMode: "none" | "lldb"
  workerLimits: { maxWorkers: number; maxThreads: number }
}) => Promise<RustOutput>

interface RustModule {
  createRustCompiler(options: {
    dependencies: { runtimeProfile: {
      protocolVersion: 1; profileId: string; moduleUrl: string; manifestPath: string
      manifestFingerprint: string; manifestReceipt: { bytes: number; sha256: string }
    } }
  }): Promise<{ check: RustCompile; compile: RustCompile }>
}

export async function compileRust({ input, debug, checkOnly }: BuildJob): Promise<Compilation> {
  requireDebugSupport()
  const { entry, dependencies } = project(input)
  if (dependencies.length) throw new Error("The browser Rust compiler supports one dependency-free source file")
  const manifestPath = "runtime/runtime-manifest.v3.json"
  const manifestReceipt = (await receipts())("wasm-rust/")[manifestPath]
  if (!manifestReceipt) throw new Error("Missing browser rustc runtime")
  const moduleUrl = new URL("wasm-rust/index.js", tools()).href
  const runtime: RustModule = await import(moduleUrl)
  const compiler = await runtime.createRustCompiler({ dependencies: { runtimeProfile: {
    protocolVersion: 1, profileId: "wasm-rust-" + manifestReceipt.sha256, moduleUrl,
    manifestPath, manifestReceipt, manifestFingerprint: manifestReceipt.sha256,
  } } })
  const { artifact, ...result } = await compiler[checkOnly ? "check" : "compile"]({
    code: entry.content, edition: "2021", crateType: "bin", targetTriple: rustTarget,
    debugMode: debug ? "lldb" : "none", // The private runtime schedules four cooperative tasks on one JSPI worker.
    workerLimits: { maxWorkers: 1, maxThreads: 4 },
  })
  if (!result.success || !artifact) return result
  if (artifact.format !== "core-wasm" || artifact.targetTriple !== rustTarget) throw new Error("Not a preview 1 module")
  return { ...result, artifact: {
    sourcePaths: { [entry.path]: "main.rs" },
    bytes: artifact.wasm, target: "wasm32-wasi", format: "wasi-core-wasm", debug: artifact.debug,
  } }
}

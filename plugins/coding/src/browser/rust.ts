import type { RuntimeAssetCacheBackend } from "@wasm-idle/core"
import { requireDebugSupport } from "./assets"
import { type BuildJob, type Compilation, type DebugDescriptor, installedTool, tools } from "./compilers"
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
  assetCache: RuntimeAssetCacheBackend
  workerLimits: { maxWorkers: number; maxThreads: number }
}) => Promise<RustOutput>

interface RustModule {
  createRustCompiler(options: {
    dependencies: Pick<ReturnType<typeof rustRuntime>, "runtimeProfile">
  }): Promise<{ check: RustCompile; compile: RustCompile }>
}

/** The compiler asks for the manifest first, then pins each runtime URL to its
 * fingerprint. The read-only cache supplies the installed, verified logical bytes. */
export function rustRuntime({ base, integrity, loader }: Awaited<ReturnType<typeof installedTool>>) {
  const manifestPath = "runtime/runtime-manifest.v3.json"
  const manifestReceipt = integrity[manifestPath]
  if (!manifestReceipt) throw new Error("Missing browser rustc runtime")
  const manifestFingerprint = manifestReceipt.sha256
  const runtimeProfile = {
    protocolVersion: 1 as const, profileId: "wasm-rust-" + manifestFingerprint,
    moduleUrl: new URL("index.js", base).href, manifestPath, manifestReceipt, manifestFingerprint,
  }
  const assets = new Map<string, string>()
  for (const asset of Object.keys(integrity)) {
    if (!asset.startsWith("runtime/")) continue
    const url = new URL(asset, base)
    if (asset !== manifestPath) url.searchParams.set("v", manifestFingerprint)
    assets.set(url.href, asset)
  }
  const assetCache: RuntimeAssetCacheBackend = {
    async read({ url, bytes, sha256 }, signal) {
      signal?.throwIfAborted()
      const asset = assets.get(url)
      if (!asset) throw new Error("Unknown Rust runtime URL")
      const expected = integrity[asset]!
      if (bytes !== expected.bytes || sha256 !== expected.sha256) throw new Error("Rust runtime receipt mismatch")
      return new Uint8Array(await loader({ asset, signal }))
    },
    async write() { return false },
  }
  return { runtimeProfile, assetCache }
}

export async function compileRust({ input, debug, checkOnly }: BuildJob): Promise<Compilation> {
  requireDebugSupport()
  const { entry, dependencies } = project(input)
  if (dependencies.length) throw new Error("The browser Rust compiler supports one dependency-free source file")
  const { runtimeProfile, assetCache } = rustRuntime(await installedTool(tools(), "wasm-rust"))
  const runtime: RustModule = await import(runtimeProfile.moduleUrl)
  const compiler = await runtime.createRustCompiler({ dependencies: { runtimeProfile } })
  const { artifact, ...result } = await compiler[checkOnly ? "check" : "compile"]({
    code: entry.content, edition: "2021", crateType: "bin", targetTriple: rustTarget,
    debugMode: debug ? "lldb" : "none", // The private runtime schedules four cooperative tasks on one JSPI worker.
    assetCache, workerLimits: { maxWorkers: 1, maxThreads: 4 },
  })
  if (!result.success || !artifact) return result
  if (artifact.format !== "core-wasm" || artifact.targetTriple !== rustTarget) throw new Error("Not a preview 1 module")
  return { ...result, artifact: {
    sourcePaths: { [entry.path]: "main.rs" },
    bytes: artifact.wasm, target: "wasm32-wasi", format: "wasi-core-wasm", debug: artifact.debug,
  } }
}

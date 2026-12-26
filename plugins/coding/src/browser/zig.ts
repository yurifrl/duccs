import { guestLimits, worker } from "./assets"
import { type BuildJob, type Compilation, type DebugDescriptor, receipts, tools } from "./compilers"
import { project } from "./project"

interface Message {
  load?: boolean
  output?: string
  error?: string
  artifact?: { bytes: Uint8Array; debug?: DebugDescriptor }
}

export async function compileZig({ input, debug }: BuildJob): Promise<Compilation> {
  const { entry, dependencies } = project(input)
  const assets = await receipts()
  const root = tools()
  const zig = worker(new URL("../", root), "zig")
  try {
    return await new Promise<Compilation>((resolve, reject) => {
      let diagnostics = ""
      zig.onerror = event => reject(new Error(event.message || "Zig worker failed"))
      zig.onmessage = ({ data }: MessageEvent<Message>) => {
        if (data.error) return resolve({ success: false, stderr: diagnostics || data.error })
        if (data.output) diagnostics += data.output
        if (data.artifact) {
          resolve({ success: true, artifact: {
            ...data.artifact, target: "wasm32-wasi", format: "wasi-core-wasm",
          }, stderr: diagnostics })
        }
        if (!data.load) return
        const backend = Object.fromEntries(Object.entries(assets("clang/")).map(([path, record]) => [path, {
          uncompressedBytes: record.bytes, uncompressedSha256: record.sha256, ...record,
        }]))
        zig.postMessage({
          prepare: true, activePath: entry.path, code: entry.content, workspaceFiles: dependencies,
          targetTriple: "wasm32-wasi", debugMode: debug ? "lldb" : "none",
          maxWasmMemoryBytes: guestLimits.maxWasmMemoryBytes,
          debugClangPath: new URL("clang/", root).href, debugClangIntegrity: backend,
        })
      }
      zig.postMessage({
        load: true, compilerUrl: new URL("wasm-zig/zig_small.wasm", root).href,
        stdlibUrl: new URL("wasm-zig/std.tar.gz", root).href, integrity: assets("wasm-zig/"),
        maxAssetBytes: 256 * 1024 ** 2,
      })
    })
  } finally { zig.terminate() }
}

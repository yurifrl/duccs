import { verifyRuntimeAssetIntegrity } from "@wasm-idle/core"
import type { BrowserClangArtifact, BrowserClangCompilerResult, DwarfDebugDescriptor } from "@wasm-idle/llvm-core/clang"
import type { BrowserInput } from "./project"

export interface DebugDescriptor extends Omit<DwarfDebugDescriptor, "compiler"> {
  compiler: { name: string }
}

export interface Module extends Omit<BrowserClangArtifact, "debug"> {
  debug?: DebugDescriptor
  sourcePaths?: Record<string, string>
}

export interface Compilation extends Omit<BrowserClangCompilerResult, "artifact"> {
  artifact?: Module
  producerDigest?: string
}

export interface BuildJob {
  input: BrowserInput
  debug: boolean
  checkOnly?: boolean
}

export type Compiler = (job: BuildJob) => Promise<Compilation>

interface Receipt {
  path: string
  bytes: number
  sha256: string
  uncompressedBytes?: number
  uncompressedSha256?: string
}

export const tools = () => new URL("tools/", location.href)

export async function receipts(root = tools(), signal?: AbortSignal) {
  const response = await fetch(new URL("index.json", root), { redirect: "error", signal })
  if (!response.ok) throw new Error("Browser toolchains have not been built")
  const { files } = await response.json() as { files: Receipt[] }
  return (prefix: string) => Object.fromEntries(files.filter(file => file.path.startsWith(prefix))
    .map(({ path, ...receipt }) => [path.slice(prefix.length), receipt]))
}

// Clang opts into its arrayBuffer() path when a provider has no readable stream.
// The pinned LLDB patch implements that same provider contract.
class BufferedAsset extends Response {
  override get body() { return null }
}

// Clang, clangd and LLDB normally read and decompress assets with JS stream
// readers. WebKit can deadlock in releaseLock() during GC. Use native body
// consumption for installed files, with the same receipts on either side of gzip.
export async function installedTool(root: URL, name: string, signal?: AbortSignal) {
  const prefix = name + "/"
  const base = new URL(prefix, root)
  const files = (await receipts(root, signal))(prefix)
  const integrity = Object.fromEntries(Object.entries(files).map(([asset, file]) => [asset, {
    bytes: file.uncompressedBytes ?? file.bytes, sha256: file.uncompressedSha256 ?? file.sha256,
  }]))
  const loader = async ({ asset, signal: request = signal }: { asset: string; signal?: AbortSignal }) => {
    request?.throwIfAborted()
    if (!Object.hasOwn(files, asset)) throw new Error(`Unknown ${name} asset ${asset}`)
    const expected = files[asset]!
    const url = new URL(asset, base)
    if (url.href !== base.href + asset) throw new Error("Invalid installed tool path")
    const response = await fetch(url, { redirect: "error", credentials: "omit", signal: request })
    if (!response.ok) throw new Error(`Could not load ${asset}`)
    const declared = response.headers.get("content-length")
    if (declared !== null && Number(declared) !== expected.bytes) throw new Error(`Unexpected size for ${asset}`)
    const stored = await response.arrayBuffer()
    const check = (buffer: ArrayBuffer, stage: "compressed" | "uncompressed") =>
      verifyRuntimeAssetIntegrity({ runtimeId: name, asset, expected, stage, bytes: new Uint8Array(buffer) })
    await check(stored, "compressed")
    request?.throwIfAborted()
    if (expected.uncompressedBytes === undefined) return stored
    const stream = new Blob([stored]).stream().pipeThrough(new DecompressionStream("gzip"), { signal: request })
    const decoded = await new Response(stream).arrayBuffer()
    await check(decoded, "uncompressed")
    request?.throwIfAborted()
    return decoded
  }
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    if (!url.startsWith(base.href)) throw new Error("Expected an installed tool URL")
    const asset = url.slice(base.href.length)
    const request = init?.signal ?? (input instanceof Request ? input.signal : signal)
    return new BufferedAsset(await loader({ asset, signal: request }))
  }
  return { base, loader, integrity, fetchImpl: Object.assign(fetchImpl, { preconnect: fetch.preconnect }) }
}

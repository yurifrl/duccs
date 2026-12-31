import { expect, test } from "bun:test"
import { gzipSync } from "node:zlib"
import { readBuffer } from "@wasm-idle/core/runtime-asset-loader"
import { preflightDebugRuntimeAssets } from "@wasm-idle/llvm-core/debug"
import { installedTool } from "./compilers"

const hash = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

test("installed tool loaders verify stored and logical bytes and stay inside their release", async () => {
  const source = new TextEncoder().encode("test module")
  const stored = gzipSync(source)
  const identity = { bytes: source.length, sha256: hash(source) }
  const compressed = { bytes: stored.length, sha256: hash(stored), uncompressedBytes: source.length }
  const files = [
    { path: "demo/plain", ...identity },
    { path: "demo/module.gz", ...compressed, uncompressedSha256: identity.sha256 },
    { path: "demo/bad-storage.gz", ...compressed, sha256: identity.sha256, uncompressedSha256: identity.sha256 },
    { path: "demo/bad-content.gz", ...compressed, uncompressedSha256: compressed.sha256 },
  ]
  using host = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname
      if (path === "/index.json") return Response.json({ files })
      return new Response(path === "/demo/plain" ? source : stored)
    },
  })
  const { loader, integrity, fetchImpl, base } = await installedTool(host.url, "demo")
  expect(integrity["module.gz"]).toEqual(identity)
  expect(await loader({ asset: "plain" })).toEqual(source.buffer)
  const module = new URL("module.gz", base)
  expect((await fetchImpl(module)).body).toBeNull()
  // Exercise both pinned consumers. The debugger used to treat a buffered
  // provider as an empty response, even though arrayBuffer() has the module.
  const runtime = { js: "plain", jsSha256: identity.sha256, wasm: "module.gz", wasmSha256: identity.sha256 }
  const manifest = {
    debugger: { transport: "message-port-jspi-v1", lldb: runtime, targetRuntime: runtime },
  } as Parameters<typeof preflightDebugRuntimeAssets>[0]
  const [compiler, debuggerAssets] = await Promise.all([
    readBuffer(module.href, undefined, 1024, undefined, fetchImpl),
    preflightDebugRuntimeAssets(manifest, base, fetchImpl, undefined, false),
  ])
  expect(compiler).toEqual(source)
  expect(debuggerAssets.lldb.wasm).toEqual(source.buffer)
  expect(debuggerAssets.targetRuntime.js).toEqual(source.buffer)
  await Promise.all(["bad-content.gz", "bad-storage.gz", "../other"].map(asset =>
    expect(loader({ asset })).rejects.toThrow()))
  await expect(fetchImpl(new URL("module.gz", host.url))).rejects.toThrow("installed")
  await expect(loader({ asset: "plain", signal: AbortSignal.abort() })).rejects.toThrow()
})

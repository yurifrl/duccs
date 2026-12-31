import { expect, test } from "bun:test"
import { gzipSync } from "node:zlib"
import { installedTool } from "./compilers"
import { rustRuntime } from "./rust"

const digest = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

test("Rust reads the installed manifest and only its exact versioned runtime assets", async () => {
  const manifest = new TextEncoder().encode("{}")
  const content = new TextEncoder().encode("sysroot pack")
  const stored = gzipSync(content)
  const path = "runtime/packs/sysroot/wasm32-wasip1.pack.gz"
  const files = [
    { path: "wasm-rust/runtime/runtime-manifest.v3.json", bytes: manifest.length, sha256: digest(manifest) },
    { path: "wasm-rust/" + path, bytes: stored.length, sha256: digest(stored),
      uncompressedBytes: content.length, uncompressedSha256: digest(content) },
    { path: "wasm-rust/index.js", bytes: content.length, sha256: digest(content) },
  ]
  const requests: string[] = []
  using host = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === "/index.json") return Response.json({ files })
      requests.push(url.pathname + url.search)
      return new Response(url.pathname.endsWith(".gz") ? stored : manifest)
    },
  })
  const tool = await installedTool(host.url, "wasm-rust")
  const { runtimeProfile, assetCache } = rustRuntime(tool)
  const manifestUrl = new URL(runtimeProfile.manifestPath, tool.base).href
  const version = "?v=" + digest(manifest)
  const url = new URL(path, tool.base).href
  const identity = { url: url + version, bytes: content.length, sha256: digest(content) }
  expect(await assetCache.read({ url: manifestUrl, ...runtimeProfile.manifestReceipt })).toEqual(manifest)
  expect(await assetCache.read(identity)).toEqual(content)
  expect(await assetCache.write(identity, content)).toBe(false)
  await Promise.all([
    url, url + "?v=other", url + version + "&v=extra", url + version + "#fragment", manifestUrl + version,
    runtimeProfile.moduleUrl + version, identity.url.replace("/wasm-rust/", "/other/"),
  ].map(url => expect(assetCache.read({ ...identity, url })).rejects.toThrow("URL")))
  await expect(assetCache.read({ ...identity, bytes: stored.length })).rejects.toThrow("receipt")
  await expect(assetCache.read({ ...identity, sha256: digest(stored) })).rejects.toThrow("receipt")
  await expect(assetCache.read(identity, AbortSignal.abort(new Error("Cancelled")))).rejects.toThrow("Cancelled")
  expect(requests).toEqual(["/wasm-rust/runtime/runtime-manifest.v3.json", "/wasm-rust/" + path])
})

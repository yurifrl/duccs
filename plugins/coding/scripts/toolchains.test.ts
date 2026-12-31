import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import cacache from "cacache"
import { packages, sha256, validateLock, verifiedBytes, type Asset } from "./toolchains"

let cache: string
beforeEach(async () => { cache = await mkdtemp(join(tmpdir(), "duccs-asset-test-")) })
afterEach(async () => { await rm(cache, { recursive: true, force: true }) })

const content = Buffer.from("export const value = 4")
const compressed = gzipSync(content)
const file: Asset = {
  ...packages["wasm-idle"].files[0], bytes: compressed.length, sha256: sha256(compressed),
  expandedBytes: content.length, expandedSha256: sha256(content), encoding: "gzip", serveAs: "decoded",
}

test("transport and decoded digests bind the staged module, including an offline second read", async () => {
  const fetches: string[] = []
  const download = async (url: string) => { fetches.push(url); return compressed }
  await expect(verifiedBytes(file, { cache, offline: true, download })).rejects.toThrow("Missing offline")
  expect(await verifiedBytes(file, { cache, download })).toEqual(content)
  expect(await verifiedBytes(file, { cache, offline: true, download })).toEqual(content)
  expect(fetches).toEqual([file.url])
  await expect(verifiedBytes({ ...file, expandedSha256: file.sha256 }, { cache })).rejects.toThrow("Decoded checksum")
  await expect(verifiedBytes({ ...file, expandedBytes: 4 }, { cache })).rejects.toThrow()
})

test("gzip sysroots are read as tar before caching, including case-insensitive path collisions", async () => {
  async function check(files: Record<string, string>) {
    const tar = await new Bun.Archive(files).bytes()
    const bytes = gzipSync(tar)
    const asset: Asset = {
      ...file, path: "sysroot.tar.gz", bytes: bytes.length, sha256: sha256(bytes), serveAs: "stored",
      expandedBytes: tar.length, expandedSha256: sha256(tar),
    }
    return verifiedBytes(asset, { cache, download: async () => bytes })
  }
  await expect(check({ "a.h": "one", "A.h": "two" })).rejects.toThrow("Duplicate path")
  expect(await cacache.get.info(cache, file.url)).toBeNull()
  const valid = await check({ "include/a.h": "one", "include/b.h": "two" })
  expect(valid.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]))
})

test("reject a damaged cache hit without redownloading or silently substituting another copy", async () => {
  await verifiedBytes(file, { cache, download: async () => compressed })
  const info = await cacache.get.info(cache, file.url)
  expect(info).toBeTruthy()
  const corrupt = Buffer.from(compressed)
  corrupt[corrupt.length - 1] ^= 1
  await writeFile(info!.path, corrupt)
  let called = false
  await expect(verifiedBytes(file, { cache, download: async () => { called = true; return compressed } })).rejects.toThrow()
  expect(called).toBe(false)
})

test("interrupted and incomplete downloads do not become valid offline hits", async () => {
  await expect(verifiedBytes(file, { cache, download: async () => { throw new Error("offline") } })).rejects.toThrow("offline")
  await expect(verifiedBytes(file, { cache, download: async () => compressed.subarray(2) })).rejects.toThrow("Download checksum")
  await expect(verifiedBytes(file, { cache, offline: true })).rejects.toThrow("Missing offline")
})

test("reject escapes, collisions, mutable origins, inconsistent revisions and dependency cycles", () => {
  const original = packages["wasm-idle"]
  const testWith = (value: unknown) => validateLock({ format: 1, packages: { ...packages, check: value } })
  for (const output of ["/absolute", "../relative", "dir/../main", "dir//main", "dir\\\\main",
    original.files[0].output.toUpperCase()]) {
    const asset = original.files[0]
    expect(() => testWith({ ...original, files: [{ ...asset, path: "new", url: asset.url.replace(asset.path, "new"), output }] })).toThrow()
  }
  for (const change of [{ dependencies: ["check"] }, { dependencies: ["missing"] }, { revision: "main" }, { unknown: true }])
    expect(() => validateLock({ format: 1, packages: { ...packages, "wasm-idle": { ...original, ...change } } })).toThrow()
  expect(() => validateLock({ format: 1, packages: { ...packages, "wasm-idle": {
    ...original, files: [{ ...file, url: file.url.replace("raw.githubusercontent.com", "example.org") }],
  } } })).toThrow("Unpinned")
})

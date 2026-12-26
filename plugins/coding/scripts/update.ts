import { forEachAsset } from "@duck/contracts/release"
import { expandAsset, fetchBytes, packages, sha256, unpackArchive, validateLock, type Asset } from "./toolchains"

const upstream = "https://raw.githubusercontent.com/seo-rii/wasm-idle/"
const max = 512 * 1024 ** 2

/** No resolver runs on the application or build paths. Upstream's static asset branch
 * has no release tags. For a new version the maintainer supplies an immutable build
 * revision after '+'. A refresh of the current version uses the already reviewed one. */
export function requestedRelease(id: string, request: string) {
  const named = /^(\d+\.\d+\.\d+)(?:\+([a-f0-9]{40}))?$/.exec(request)
  if (!named || !["wasm-idle", "zig", "rust", "zls"].includes(id))
    throw new Error("Expected a tool ID and exact version")
  const [, version, revision] = named
  if (id === "zls") {
    if (revision) throw new Error("ZLS uses its upstream release tag")
    return { version, revision: undefined }
  }
  if (!revision && packages[id].version !== version)
    throw new Error("Specify version+revision for an untagged wasm-idle build")
  return { version, revision: revision || packages["producer-records"].revision }
}

interface Receipt { bytes?: number; sha256?: string; uncompressedSha256?: string; uncompressedBytes?: number }

function compare(path: string, data: Asset, expected: Receipt) {
  if (expected.sha256 && data.sha256 !== expected.sha256 ||
      expected.bytes !== undefined && data.bytes !== expected.bytes ||
      expected.uncompressedBytes !== undefined && data.expandedBytes !== expected.uncompressedBytes ||
      expected.uncompressedSha256 && data.expandedSha256 !== expected.uncompressedSha256)
    throw new Error("Producer checksum mismatch: " + path)
}

async function observe(file: Asset, body: Buffer) {
  const decoded = await expandAsset(body, file.encoding, max)
  file.bytes = body.length
  file.sha256 = sha256(body)
  file.expandedBytes = decoded.length
  file.expandedSha256 = sha256(decoded)
  if (!file.archive) return
  const { entries, bytes, sha256: hash } = await unpackArchive(body, max)
  if (entries.size !== file.archive.members.length) throw new Error("Review the changed release layout")
  file.archive.bytes = bytes
  file.archive.sha256 = hash
  await forEachAsset(file.archive.members, async member => {
    const value = entries.get(member.name)
    if (!value) throw new Error("Missing archive member " + member.name)
    member.bytes = value.size
    member.sha256 = sha256(await value.bytes())
  })
}

/** Only the existing approved path list can trigger a download. Unknown layouts require review. */
export async function proposal(id: string, request: string, download = fetchBytes) {
  const next = structuredClone(packages)
  const { version, revision } = requestedRelease(id, request)
  const json = async (url: string) => JSON.parse((await download(url, 4 * 1024 ** 2)).toString())
  if (!revision) {
    const api = "https://api.github.com/repos/zigtools/zls/"
    const [release, commit] = await Promise.all([json(api + "releases/tags/" + version), json(api + "commits/" + version)])
    const pkg = next.zls
    const file = pkg.files[0]
    const asset = release.assets.find((item: { name: string }) => item.name === file.path)
    if (release.tag_name !== version || !/^sha256:[a-f0-9]{64}$/.test(asset?.digest))
      throw new Error("Missing release asset checksum")
    file.url = `https://github.com/zigtools/zls/releases/download/${version}/${file.path}`
    pkg.version = version
    pkg.revision = commit.sha
    const bytes = await download(file.url, Math.min(max, asset.size))
    if ("sha256:" + sha256(bytes) !== asset.digest || bytes.length !== asset.size) throw new Error("ZLS receipt mismatch")
    await observe(file, bytes)
  } else {
    const producer = next["producer-records"]
    const docs = new Map<string, Buffer>()
    const records = [...producer.files, ...[...next["wasm-idle"].files, ...next.rust.files].filter(file =>
      file.path.includes("runtime-manifest."))]
    await forEachAsset(records, async file => {
      docs.set(file.path, await download(upstream + revision + "/" + file.path, 4 * 1024 ** 2))
    })
    const document = (path: string) => JSON.parse(docs.get(path)!.toString())
    const clang = document("clang/runtime-build.json")
    const debug = document("wasm-debug-private/runtime-manifest.v2.json")
    const rust = document("wasm-rust/runtime/runtime-manifest.v3.json")
    const graph = document("wasm-rust/runtime-executable-graph.v1.json")
    const zig = document("wasm-zig/runtime-build.json").upstream
    const zigCommit = /^https:\/\/raw\.githubusercontent\.com\/seo-rii\/wasm-llvm\/([a-f0-9]{40})\/artifacts\/zig-browser$/.exec(zig.releaseBaseUrl)?.[1]
    if (!zigCommit || debug.debugger.transport !== "message-port-jspi-v1" ||
        debug.version !== document("clang/runtime-manifest.v1.json").version ||
        graph.format !== "wasm-idle-rust-executable-graph-v1" || rust.manifestVersion !== 3)
      throw new Error("Incompatible browser runtime manifest")
    const expected = new Map<string, Receipt>()
    for (const item of clang.assets)
      expected.set(item.asset.includes("/") ? item.asset : "clang/bin/" + item.asset, { bytes: item.size, sha256: item.sha256 })
    for (const tool of [debug.debugger.lldb, debug.debugger.targetRuntime]) {
      expected.set("wasm-debug-private/" + tool.js, { sha256: tool.jsSha256 })
      expected.set("wasm-debug-private/" + tool.wasm, { uncompressedSha256: tool.wasmSha256 })
    }
    for (const [name, value] of Object.entries(graph.modules)) {
      const module = value as { delivery: { storagePath: string }; storage: Receipt; logical: Receipt }
      const path = "wasm-rust/" + module.delivery.storagePath
      if (!next.rust.files.some(f => f.path === path && f.output === "wasm-rust/" + name))
        throw new Error("Review the changed Rust executable graph")
      expected.set(path, { ...module.storage, uncompressedBytes: module.logical.bytes, uncompressedSha256: module.logical.sha256 })
    }
    for (const [path, receipt] of Object.entries(rust.assetReceipts)) expected.set(path, receipt as Receipt)
    for (const [name, receipt] of Object.entries(zig.inputs)) expected.set("artifacts/zig-browser/" + name, receipt as Receipt)
    next.zig.version = zig.producerReceipt.version
    next.rust.version = rust.compilerProvenance.version
    if (id === "wasm-idle") producer.version = next[id].version = version
    if (next[id].version !== version) throw new Error("Upstream version disagrees with the request")
    const pins = {
      "producer-records": revision, "wasm-idle": revision, rust: revision, zig: zigCommit,
      "rust-license": rust.compilerProvenance.revision, "wamr-license": debug.debugger.targetRuntime.revision,
    }
    next["rust-license"].version = next.rust.version
    const files = Object.entries(pins).flatMap(([key, sha]) => {
      const pkg = next[key]
      for (const file of pkg.files) file.url = file.url.replace("/" + pkg.revision + "/", "/" + sha + "/")
      pkg.revision = sha
      return pkg.files
    })
    validateLock({ format: 1, packages: next })
    await forEachAsset(files, async file => {
      const receipt = expected.get(file.path)
      const source = docs.get(file.path)
      if (!source && !receipt && !file.output.startsWith("licenses/")) throw new Error("Missing producer receipt: " + file.path)
      await observe(file, source ?? await download(file.url, Math.min(receipt?.bytes ?? max, max)))
      if (receipt) compare(file.path, file, receipt)
    })
  }
  validateLock({ format: 1, packages: next })
  return { format: 1, packages: next }
}

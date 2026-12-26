import { createHash } from "node:crypto"
import { forEachAsset as concurrent } from "@duck/contracts/release"
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { promisify } from "node:util"
import { gunzip } from "node:zlib"
import cacache from "cacache"
import { list } from "tar"
import { XzReadableStream } from "xz-decompress"
import { z } from "zod"
import locked from "../toolchains.lock.json"

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const size = z.number().int().positive().max(512 * 1024 ** 2)
const path = z.string().regex(/^(?:[a-zA-Z0-9_+@-][a-zA-Z0-9_.+@-]*\/)*[a-zA-Z0-9_+@-][a-zA-Z0-9_.+@-]*$/)
const archive = z.strictObject({
  format: z.literal("tar.xz"), bytes: size, sha256: digest,
  members: z.array(z.strictObject({ name: path, output: path.optional(), bytes: size, sha256: digest })).min(1),
})
const asset = z.strictObject({
  archive: archive.optional(),
  path, url: z.url(), bytes: size, sha256: digest, encoding: z.enum(["identity", "gzip"]),
  expandedBytes: size, expandedSha256: digest, output: path, serveAs: z.enum(["stored", "decoded"]),
})
const id = z.string().regex(/^[a-z][a-z0-9-]*$/)
const pkg = z.strictObject({
  version: z.string().min(1), target: z.string().min(1), profiles: z.array(id),
  dependencies: z.array(id), licenses: z.array(path).min(1), revision: z.string().regex(/^[a-f0-9]{40}$/),
  files: z.array(asset).min(1), buildOnly: z.boolean().optional(),
})
const manifest = z.strictObject({ format: z.literal(1), packages: z.record(id, pkg) })
export type Asset = z.infer<typeof asset>
type Package = z.infer<typeof pkg>
export const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex")
const decode = promisify(gunzip)
const plugin = resolve(import.meta.dir, "..")
const cacheRoot = resolve(plugin, "node_modules/.cache/toolchains")
const local = process.env.DUCK_TOOLCHAIN_CACHE || join(cacheRoot, "cacache")
const releases = join(cacheRoot, "releases")
const sum = (file: Asset) => `sha256-${Buffer.from(file.sha256, "hex").toString("base64")}`

function unique(names: Set<string>, name: string) {
  const key = name.toLowerCase()
  if (names.has(key)) throw new Error(`Duplicate path ${name}`)
  names.add(key)
}

export function validateLock(value: unknown) {
  const { packages } = manifest.parse(value)
  const names = new Set<string>()
  const sources = new Set<string>()
  const seen = new Set<string>()
  const active = new Set<string>()
  function visit(name: string) {
    if (seen.has(name)) return
    if (active.has(name)) throw new Error(`Dependency cycle at ${name}`)
    const item = packages[name]
    if (!Object.hasOwn(packages, name)) throw new Error(`Unknown package ${name}`)
    active.add(name)
    item.dependencies.forEach(visit)
    active.delete(name)
    for (const file of item.files) {
      const url = new URL(file.url)
      const raw = url.origin === "https://raw.githubusercontent.com" &&
        url.pathname.endsWith(`/${item.revision}/${file.path}`)
      const zls = name === "zls" && file.archive && /^\d+\.\d+\.\d+$/.test(item.version) &&
        file.url === `https://github.com/zigtools/zls/releases/download/${item.version}/zls-wasm32-wasi.tar.xz` &&
        file.path === "zls-wasm32-wasi.tar.xz"
      if (url.username || url.password || url.search || url.hash || !(raw || zls))
        throw new Error(`Unpinned source for ${file.path}`)
      if (file.archive) {
        if (item.buildOnly || file.serveAs !== "stored" || file.encoding !== "identity")
          throw new Error("An archive requires its original compressed bytes")
        const members = new Set<string>()
        for (const member of file.archive.members) {
          unique(members, member.name)
          if (member.output) unique(names, member.output)
        }
      }
      unique(sources, file.url)
      unique(names, file.output)
    }
    seen.add(name)
  }
  Object.keys(packages).forEach(visit)
  if (!seen.size) throw new Error("Empty toolchain lock")
  return packages
}

function checkArchive(data: Buffer) {
  const names = new Set<string>()
  return list({ input: data, strict: true, codecs: [], onEntry(entry) {
    const name = entry.path.replace(/\/$/, "")
    if (entry.type !== "File" && entry.type !== "Directory") throw new Error(`Unsafe tar entry ${name}`)
    if (name.startsWith("/") || /[\\:\0]/.test(name) || name.split("/").some(s => !s || s === "." || s === ".."))
      throw new Error(`Unsafe tar path ${name}`)
    unique(names, name)
  } }).then(() => { if (!names.size) throw new Error("Empty archive") })
}

export async function fetchBytes(url: string, limit: number) {
  const signal = AbortSignal.timeout(120_000)
  let response = await fetch(url, { redirect: "manual", signal })
  if (response.status === 302 && new URL(url).origin === "https://github.com") {
    const target = new URL(response.headers.get("location") ?? "", url)
    if (target.origin !== "https://release-assets.githubusercontent.com" || target.username || target.password)
      throw new Error("Unexpected release redirect")
    response = await fetch(target, { redirect: "error", signal })
  }
  if (!response.ok || !response.body) throw new Error(`${url} returned ${response.status}`)
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.byteLength
    if (length > limit) throw new Error(`Download exceeds expected length for ${url}`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, length)
}

export async function expandAsset(bytes: Buffer, encoding: Asset["encoding"], limit: number) {
  return encoding === "gzip" ? decode(bytes, { maxOutputLength: limit }) : bytes
}

export interface InstallOptions {
  cache?: string
  offline?: boolean
  download?: typeof fetchBytes
}

export async function verifiedBytes(file: Asset, options: InstallOptions = {}) {
  const cache = options.cache || local
  const present = await cacache.get.hasContent(cache, sum(file))
  if (!present && options.offline) throw new Error(`Missing offline asset ${file.path}`)
  const stored = present
    ? await cacache.get.byDigest(cache, sum(file))
    : await (options.download ?? fetchBytes)(file.url, file.bytes)
  if (stored.length !== file.bytes || sha256(stored) !== file.sha256)
    throw new Error(`Download checksum mismatch for ${file.path}`)
  const expanded = await expandAsset(stored, file.encoding, file.expandedBytes)
  if (expanded.length !== file.expandedBytes || sha256(expanded) !== file.expandedSha256)
    throw new Error(`Decoded checksum mismatch for ${file.path}`)
  if (file.path.endsWith(".tar.gz")) await checkArchive(expanded)
  if (!present) await cacache.put(cache, file.url, stored, { algorithms: ["sha256"], integrity: sum(file) })
  return file.serveAs === "stored" ? stored : expanded
}

export async function unpackArchive(bytes: Buffer, limit: number) {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of new XzReadableStream(new Blob([new Uint8Array(bytes)]).stream())) {
    size += chunk.byteLength
    if (size > limit) throw new Error("Expanded archive larger than expected")
    chunks.push(chunk)
  }
  const data = Buffer.concat(chunks, size)
  await checkArchive(data)
  return { bytes: size, sha256: sha256(data), entries: await new Bun.Archive(data).files() }
}

async function installArchive(bytes: Buffer, info: z.infer<typeof archive>, write: (path: string, bytes: Uint8Array) => Promise<void>) {
  const { bytes: size, sha256: hash, entries } = await unpackArchive(bytes, info.bytes)
  if (size !== info.bytes || hash !== info.sha256) throw new Error("Expanded archive checksum mismatch")
  if (entries.size !== info.members.length) throw new Error("Unexpected archive contents")
  await concurrent(info.members, async member => {
    const file = entries.get(member.name)
    if (!file || file.size !== member.bytes) throw new Error(`Invalid archive member ${member.name}`)
    const content = await file.bytes()
    if (sha256(content) !== member.sha256) throw new Error(`Archive member checksum mismatch: ${member.name}`)
    if (member.output) await write(member.output, content)
  })
}

const llvm = dirname(Bun.resolveSync("@wasm-idle/llvm-core/package.json", plugin))
const pprof = resolve(dirname(Bun.resolveSync("pprof-format", plugin)), "../..")
const rpc = resolve(dirname(Bun.resolveSync("vscode-jsonrpc", plugin)), "../..")
const xml = dirname(Bun.resolveSync("saxes", plugin))
const licenses: Record<string, string> = {
  "licenses/pprof.txt": join(pprof, "LICENSE"),
  "licenses/pprof-notice.txt": join(pprof, "NOTICE"),
  "licenses/pprof-third-party.txt": join(pprof, "LICENSE-3rdparty.csv"),
  "licenses/wasm-memprof.txt": resolve(dirname(Bun.resolveSync("wasm-memprof", plugin)), "../LICENSE"),
  "licenses/jsonrpc.txt": join(rpc, "License.txt"),
  "licenses/jsonrpc-third-party.txt": join(rpc, "thirdpartynotices.txt"),
  "licenses/xmlchars.txt": join(dirname(Bun.resolveSync("xmlchars", xml)), "LICENSE"),
  "licenses/llvm.txt": join(llvm, "LICENSE.llvm.txt"),
  "licenses/emscripten.txt": join(llvm, "LICENSE.emscripten.txt"),
  "licenses/wasm-idle.txt": join(llvm, "LICENSE.txt"),
  "licenses/fflate.txt": resolve(dirname(Bun.resolveSync("fflate", llvm)), "../LICENSE"),
  "licenses/wasi.txt": resolve(dirname(Bun.resolveSync("@bjorn3/browser_wasi_shim", llvm)), "../LICENSE-MIT"),
}

export const packages = validateLock(locked)
const files = Object.values(packages).flatMap(item => item.files)
const buildInputs = new Set(Object.values(packages).filter(item => item.buildOnly).flatMap(item => item.files))
const deliveries = files.filter(file => !buildInputs.has(file)).flatMap(file => file.archive
  ? file.archive.members.flatMap(({ output, bytes, sha256 }) => output ? [{ path: output, bytes, sha256 }] : [])
  : [{
  ...(file.encoding === "gzip" && file.serveAs === "stored"
    ? { uncompressedBytes: file.expandedBytes, uncompressedSha256: file.expandedSha256 } : {}),
  path: file.output, bytes: file.serveAs === "stored" ? file.bytes : file.expandedBytes,
  sha256: file.serveAs === "stored" ? file.sha256 : file.expandedSha256,
}])
const notices = [...new Set(Object.values(packages).flatMap(item => item.licenses))]
  .filter(name => !deliveries.some(file => file.path === name))
  .map(path => ({ path, source: licenses[path] }))

async function releaseIndex() {
  const all = [...deliveries, ...await Promise.all(notices.map(async ({ path, source }) => {
    if (!source) throw new Error(`Unknown license ${path}`)
    const bytes = await Bun.file(source).bytes()
    return { path, bytes: bytes.length, sha256: sha256(bytes) }
  }))]
  all.sort((a, b) => a.path.localeCompare(b.path, "en"))
  return JSON.stringify({ format: 1, files: all })
}

async function listFiles(root: string): Promise<string[]> {
  return (await Promise.all((await readdir(root, { withFileTypes: true })).map(async item => {
    if (item.isFile()) return [item.name]
    if (!item.isDirectory()) throw new Error(`Unexpected link or device ${item.name}`)
    return (await listFiles(join(root, item.name))).map(name => item.name + "/" + name)
  }))).flat()
}

export async function verify(root: string) {
  const index = await releaseIndex()
  const expected = JSON.parse(index).files as typeof deliveries
  const names = await listFiles(root)
  if (names.length !== expected.length + 1 || (await Bun.file(join(root, "index.json")).text()) !== index)
    throw new Error("Incomplete or mixed browser toolchain release")
  await concurrent(expected, async ({ path, bytes, sha256: hash }) => {
    const file = Bun.file(join(root, path))
    if (file.size !== bytes || sha256(await file.bytes()) !== hash) throw new Error(`Corrupt staged file ${path}`)
  })
  return sha256(index)
}

export async function stage(root: string, options: InstallOptions = {}) {
  const write = async (path: string, bytes: Uint8Array | string) => {
    const filename = join(root, path)
    await mkdir(dirname(filename), { recursive: true })
    await writeFile(filename, bytes, { flag: "wx" })
  }
  await concurrent([
    () => concurrent(files, async file => {
      const bytes = await verifiedBytes(file, options)
      if (file.archive) await installArchive(bytes, file.archive, write)
      else if (!buildInputs.has(file)) await write(file.output, bytes)
    }),
    ...notices.map(({ path, source }) => async () => write(path, await Bun.file(source).bytes())),
    async () => write("index.json", await releaseIndex()),
  ], start => start())
  return verify(root)
}

export async function sync(options: InstallOptions = {}) {
  await mkdir(releases, { recursive: true })
  const next = await mkdtemp(join(releases, ".building-"))
  try {
    const id = await stage(next, options)
    const output = join(releases, id)
    try { await rename(next, output) } catch (error) {
      if (!["ENOTEMPTY", "EEXIST"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error
      await verify(output)
    }
    return output
  } finally {
    await rm(next, { recursive: true, force: true })
  }
}

async function status(name: string, item: Package) {
  const cached = await Promise.all(item.files.map(file => cacache.get.hasContent(local, sum(file))))
  return {
    name, version: item.version, target: item.target, bytes: item.files.reduce((n, file) => n + file.bytes, 0),
    source: item.files[0].url, licenses: item.licenses, cached: cached.every(Boolean),
    dependents: Object.keys(packages).filter(key => packages[key].dependencies.includes(name)),
  }
}

if (import.meta.main) {
  const [command, ...args] = Bun.argv.slice(2)
  switch (command) {
    case "list": console.log(await Promise.all(Object.entries(packages).map(([name, item]) => status(name, item)))); break
    case "update": {
      const { proposal } = await import("./update")
      console.log(JSON.stringify(await proposal(args[0], args[1]), null, 2))
      break
    }
    case "sync": console.log(await sync({ offline: args.includes("--offline") })); break
    case "verify": console.log(await verify(join(releases, sha256(await releaseIndex())))); break
    default: throw new Error("Usage: toolchains list | update <id> <version> | sync [--offline] | verify")
  }
}

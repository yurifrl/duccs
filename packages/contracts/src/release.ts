import { createHash } from "node:crypto"
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from "node:fs"
import { readdir } from "node:fs/promises"
import { join, relative, sep } from "node:path"
import { z } from "zod"
import type { StorageMode } from "./wire"

/** A release has a single, replaceable pointer and an immutable file inventory. */
export const POINTER = "current.json"
export const INVENTORY = "release.json"
export const RELEASES = "releases"

/** Pin asset imports and identify a deployment before the browser has a socket.
 * A bare server address must never open a disconnected sample workspace. */
export function releaseBase(id: string, mode: StorageMode = "local", auth?: "setup" | "google") {
  const marker = mode === "production" ? ' data-storage="production"' : ""
  const access = auth ? ` data-auth="${auth}"` : ""
  return `<base href="/${RELEASES}/${id}/"${marker}${access}>`
}

/** Workers decode compressed tool bytes themselves, including in development. */
export function runtimeType(path: string): string | undefined {
  if (path.endsWith(".wasm")) return "application/wasm"
  if (path.endsWith(".js")) return "text/javascript; charset=utf-8"
  if (path.endsWith(".gz") || path.endsWith(".bin")) return "application/octet-stream"
  if (path.endsWith(".json")) return "application/json"
  return undefined
}

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const pointer = z.strictObject({ current: digest, previous: digest.optional() })

export function runtimePath(name: string): boolean {
  return !/[\\?#%:\u0000-\u001f]/.test(name) &&
    name.split("/").every(part => part !== "" && part !== "." && part !== "..")
}

const inventory = z.array(z.strictObject({
  path: z.string().refine(runtimePath),
  bytes: z.number().int().nonnegative(),
  sha256: digest,
})).nonempty()
export type RuntimeFile = z.infer<typeof inventory>[number]

export function releaseId(files: RuntimeFile[]): string {
  return createHash("sha256").update(JSON.stringify(files)).digest("hex")
}

export function readPointer(root: string) {
  const path = join(root, POINTER)
  return existsSync(path) ? pointer.parse(JSON.parse(readFileSync(path, "utf8"))) : undefined
}

export function releaseFolder(root: string, id: string): string {
  return join(root, RELEASES, digest.parse(id))
}

/** Verify the index before trusting any path. The publisher and desktop packer
 * also verify the bytes. Hosts only need the index and the single requested file. */
export function openRelease(root: string, id: string) {
  const dir = releaseFolder(realpathSync(root), id)
  const index = join(dir, INVENTORY)
  if (realpathSync(index) !== index) throw new Error("A release may not follow links")
  const files = inventory.parse(JSON.parse(readFileSync(index, "utf8")))
  if (releaseId(files) !== id) throw new Error("Release index does not match its ID")
  const sizes = new Map(files.map(file => [file.path, file.bytes]))
  return {
    id, dir, files,
    resolve(path: string): string | undefined {
      const size = sizes.get(path)
      if (size === undefined) return undefined
      const file = join(dir, path)
      const stat = statSync(file, { throwIfNoEntry: false })
      if (stat?.isFile() && stat.size === size && realpathSync(file) === file) return file
      return undefined
    },
  }
}

export type Release = ReturnType<typeof openRelease>

/** Bound open streams and memory on large compiler packages. */
export async function inventoryOf(root: string, sealed = false) {
  const files: RuntimeFile[] = []
  const names = new Set<string>()
  const entries = await readdir(root, { withFileTypes: true, recursive: true })
  for (const item of entries) {
    const path = relative(root, join(item.parentPath, item.name)).split(sep).join("/")
    if (item.isDirectory()) continue
    if (sealed && path === INVENTORY) continue
    const key = path.toLowerCase()
    if (!item.isFile() || !runtimePath(path) || names.has(key) || key === INVENTORY) {
      throw new Error(`Invalid release file: ${path}`)
    }
    names.add(key)
    files.push({ path, bytes: 0, sha256: "" })
  }
  await forEachAsset(files, async file => {
    const h = createHash("sha256")
    for await (const chunk of createReadStream(join(root, file.path))) {
      h.update(chunk)
      file.bytes += chunk.byteLength
    }
    file.sha256 = h.digest("hex")
  })
  if (!files.length) throw new Error("Empty release")
  return files.sort((a, b) => a.path < b.path ? -1 : 1)
}

export async function verifiedRelease(root: string, id = readPointer(root)?.current) {
  if (!id) throw new Error(`No verified release at ${root}`)
  const release = openRelease(root, id)
  if (releaseId(await inventoryOf(release.dir, true)) !== release.id) {
    throw new Error(`Release files changed: ${release.dir}`)
  }
  return release
}

/** Bound streams, downloads and decoded sysroots. Before cleanup, wait for every writer. */
export async function forEachAsset<T>(items: readonly T[], job: (item: T) => Promise<void>, parallelism = 4) {
  if (!Number.isSafeInteger(parallelism) || parallelism < 1) throw new RangeError("Invalid asset parallelism")
  const queue = items.values()
  const results = await Promise.allSettled(Array.from({ length: Math.min(parallelism, items.length) }, async () => {
    for (const item of queue) await job(item)
  }))
  for (const result of results) if (result.status === "rejected") throw result.reason
}

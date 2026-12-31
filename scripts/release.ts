import { randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import {
  INVENTORY, POINTER, RELEASES, inventoryOf, readPointer, releaseFolder, releaseId, verifiedRelease,
  type Release,
} from "../packages/contracts/src/release"

export { verifiedRelease }

/** A package or offline check needs just one verified release, with its own
 * local pointer. Avoid copying unrelated generations or development caches. */
export async function copyRelease(root: string, release: Release) {
  await cp(release.dir, releaseFolder(root, release.id), { recursive: true, errorOnExist: true, force: false })
  await writeFile(join(root, POINTER), JSON.stringify({ current: release.id }), { flag: "wx" })
  await verifiedRelease(root)
}

/** The only mutable file lies beside the release directories. Never discard an
 * older directory, since an open window can still be loading workers from it. */
async function select(root: string, release: Release) {
  const previous = readPointer(root)?.current
  if (previous !== release.id) {
    const temp = join(root, `.${POINTER}.${randomUUID()}`)
    try {
      await writeFile(temp, JSON.stringify({ current: release.id, previous }), { flag: "wx" })
      await rename(temp, join(root, POINTER))
    } finally {
      await rm(temp, { force: true })
    }
  }
  return release
}

export async function rollback(root: string) {
  const previous = readPointer(root)?.previous
  if (!previous) throw new Error("No previous release")
  return select(root, await verifiedRelease(root, previous))
}

export async function publish(
  root: string,
  build: (stage: string) => Promise<void>,
  beforeSelect?: (release: Release) => Promise<void>,
) {
  await mkdir(dirname(root), { recursive: true })
  const scratch = await mkdtemp(root + ".stage-")
  try {
    const stage = join(scratch, "payload")
    await mkdir(stage)
    await build(stage)
    const files = await inventoryOf(stage)
    const id = releaseId(files)
    await writeFile(join(stage, INVENTORY), JSON.stringify(files), { flag: "wx" })
    const dest = releaseFolder(root, id)
    const candidate = releaseFolder(scratch, id)
    await mkdir(dirname(candidate), { recursive: true })
    await rename(stage, candidate)
    if (beforeSelect) {
      // A packager must consume verified bytes. Keep an unsuccessful candidate
      // private, even when a parallel build publishes the same generation.
      if (existsSync(dest)) await verifiedRelease(root, id)
      await beforeSelect(await verifiedRelease(scratch, id))
    }
    await mkdir(join(root, RELEASES), { recursive: true })
    try {
      await rename(candidate, dest)
    } catch (error) {
      // A reproducible rebuild can reuse a generation only if it still verifies.
      if (!existsSync(dest)) throw error
    }
    return await select(root, await verifiedRelease(root, id))
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

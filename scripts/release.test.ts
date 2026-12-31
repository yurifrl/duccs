import { mkdtempSync, rmSync } from "node:fs"
import { readdir, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, expect, test } from "bun:test"
import { forEachAsset, readPointer, RELEASES } from "../packages/contracts/src/release"
import { publish, rollback, verifiedRelease } from "./release"

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function workspace() {
  const root = mkdtempSync(join(tmpdir(), "ducc-release-"))
  roots.push(root)
  return join(root, "out")
}

function app(text: string) {
  return async (stage: string) => { await writeFile(join(stage, "index.html"), text) }
}

test("publication is reproducible, a failed build or package leaves both selections intact", async () => {
  const root = workspace()
  const first = await publish(root, app("one"))
  const second = await publish(root, app("two"))
  expect((await publish(root, app("two"))).id).toBe(second.id)
  const pair = { current: second.id, previous: first.id }
  expect(readPointer(root)).toEqual(pair)
  const fail = async () => { throw new Error("interrupted") }
  await expect(publish(root, fail)).rejects.toThrow("interrupted")
  await expect(publish(root, app("three"), fail)).rejects.toThrow("interrupted")
  expect((await readdir(join(root, RELEASES))).sort()).toEqual([first.id, second.id].sort())
  expect(await readdir(dirname(root))).toEqual(["out"])
  expect(readPointer(root)).toEqual(pair)
  expect((await rollback(root)).id).toBe(first.id)
  expect(readPointer(root)).toEqual({ current: first.id, previous: second.id })
  expect(second.resolve("index.html")).toBeDefined()
})

test("the packager sees a verified private generation until it succeeds", async () => {
  const root = workspace()
  const initial = await publish(root, app("initial"))
  const next = await publish(root, app("candidate"), async staged => {
    expect(readPointer(root)?.current).toBe(initial.id)
    expect(await readdir(join(root, RELEASES))).toEqual([initial.id])
    expect(await Bun.file(staged.resolve("index.html")!).text()).toBe("candidate")
  })
  expect(readPointer(root)).toEqual({ current: next.id, previous: initial.id })
  expect((await verifiedRelease(root)).id).toBe(next.id)
  expect(await readdir(dirname(root))).toEqual(["out"])
})

test("verification detects same-size damage and refuses reuse and rollback", async () => {
  const root = workspace()
  const first = await publish(root, app("one"))
  const second = await publish(root, app("two"))
  await writeFile(join(first.dir, "index.html"), "bad")
  await expect(verifiedRelease(root, first.id)).rejects.toThrow("changed")
  await expect(publish(root, app("one"))).rejects.toThrow("changed")
  await expect(rollback(root)).rejects.toThrow("changed")
  expect(readPointer(root)?.current).toBe(second.id)
})

test("unindexed files and links cannot become browser assets", async () => {
  const root = workspace()
  const first = await publish(root, app("one"))
  await writeFile(join(first.dir, "extra"), "unlisted")
  expect(first.resolve("extra")).toBeUndefined()
  expect(first.resolve("../index.html")).toBeUndefined()
  await expect(verifiedRelease(root)).rejects.toThrow("changed")
  await expect(publish(root, async stage => {
    await symlink(join(first.dir, "extra"), join(stage, "index.html"))
  })).rejects.toThrow("Invalid release file")
  expect(readPointer(root)?.current).toBe(first.id)
})

test("asset jobs honor narrower app limits and settle writers before failure cleanup", async () => {
  let active = 0
  let maximum = 0
  const completed: number[] = []
  await expect(forEachAsset([1, 2, 3], async value => {
    active++
    maximum = Math.max(active, maximum)
    try {
      if (value === 1) {
        await Promise.resolve()
        throw new Error("failed asset")
      }
      await Bun.sleep(5)
      completed.push(value)
    } finally {
      active--
    }
  }, 2)).rejects.toThrow("failed asset")
  expect(active).toBe(0)
  expect(maximum).toBe(2)
  expect(completed).toContain(2)
  await expect(forEachAsset(["ignored"], async () => {}, 0)).rejects.toThrow("parallelism")
})

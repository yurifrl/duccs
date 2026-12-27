import { describe, expect, test } from "bun:test"

import { type DuckSpec, duckForImport } from "@duck/contracts"
import { openRoomStore } from "../rooms/rooms"
import { openDocumentStore } from "../storage/documents"
import { duckSpec, scriptedEngine } from "../testing"
import { openDuckRegistry } from "./registry"

const shipped = duckSpec({ id: "reader", origin: "installed", name: "Reader" })

function fixture() {
  const documents = openDocumentStore({ engine: scriptedEngine() })
  const registry = openDuckRegistry({ documents })
  async function install(...bundledDucks: DuckSpec[]) {
    const host = openDuckRegistry({ documents, bundledDucks })
    await host.installBundled()
    return host
  }
  return { documents, registry, install }
}

describe("bundled ducks", () => {
  test("an explicit manifest installs once, refreshes changed versions and never rewrites users", async () => {
    const { registry, install } = fixture()
    await registry.installBundled()
    expect(await registry.list()).toEqual([])
    const extra = duckSpec({ id: "extra" })
    await registry.save(extra)
    const first = await install(shipped)
    const bundled: DuckSpec = { ...shipped, bundled: true }
    expect(await first.getVersioned("reader")).toEqual({ spec: bundled, version: 1 })
    expect(await first.getVersioned("reader@1")).toBeUndefined()
    await first.installBundled()
    expect(await first.versions("reader")).toEqual([1])

    const next = await install({ ...shipped, title: "A new title" })
    expect(await next.getVersioned("reader")).toEqual({ spec: { ...bundled, title: "A new title" }, version: 2 })
    expect(await next.version("reader", 1)).toEqual(bundled)
    expect(await next.getVersioned("extra")).toEqual({ spec: extra, version: 1 })
    expect(await next.list()).toHaveLength(2)
  })

  test("protects the live definition against forged markers, marker removal and legacy rollback", async () => {
    const { registry, install } = fixture()
    await registry.save(shipped)
    const host = await install(shipped)
    expect(await host.list()).toEqual([{ ...shipped, bundled: true }])
    const blocked = { code: "forbidden" }
    await expect(host.save({ ...shipped, instructions: "replace" }, 2)).rejects.toMatchObject(blocked)
    await expect(host.save({ ...shipped, bundled: true }, 2)).rejects.toMatchObject(blocked)
    await expect(host.save({ ...shipped, id: "fake", bundled: true })).rejects.toMatchObject(blocked)
    await expect(host.rollback("reader", 1, 2)).rejects.toMatchObject(blocked)
    expect(await host.versions("reader")).toEqual([1, 2])
    const copy = duckForImport({ ...shipped, bundled: true, id: "mine" })
    await host.save(copy)
    expect(await host.get("mine")).toEqual({ ...shipped, id: "mine", origin: "custom" })
  })

  test("a customized legacy ID retains its history and links across restarts and upgrades", async () => {
    const { documents, registry, install } = fixture()
    const rooms = openRoomStore({ documents })
    const room = await rooms.create({ name: "Team", duckIds: ["reader"] })
    const original = await registry.save(shipped)
    const personal = await registry.save({ ...shipped, instructions: "my changes" }, original.version)
    const host = await install(shipped)
    const ducks = await host.list()
    expect(ducks).toHaveLength(2)
    const builtIn = ducks.find((duck) => duck.bundled)!
    expect(builtIn.id).not.toBe("reader")
    expect(await host.getVersioned("reader")).toEqual(personal)
    expect(await host.version("reader", 1)).toEqual(shipped)
    expect((await rooms.get(room.id))?.duckIds).toEqual(["reader"])
    await rooms.addDuck(room.id, builtIn.id)
    const updated = await install({ ...shipped, name: "New reader" })
    expect((await updated.get(builtIn.id))?.name).toBe("New reader")
    expect(await updated.list()).toHaveLength(2)
    await rooms.removeDuck(room.id, builtIn.id)
    await updated.installBundled()
    expect((await rooms.get(room.id))?.duckIds).toEqual(["reader"])
    expect(await updated.versions(builtIn.id)).toEqual([1, 2])
    await updated.save({ ...personal.spec, name: "Mine" }, personal.version)
    expect((await updated.get("reader"))?.name).toBe("Mine")
  })

  test("an occupied alternate ID cannot be overwritten or cause copies on each start", async () => {
    const { registry, install } = fixture()
    const user = duckSpec({ id: "reader" })
    const other = { ...user, id: "bundled-1-reader" }
    await Promise.all([registry.save(user), registry.save(other)])
    const host = await install(shipped)
    const bundled = (await host.list()).find((duck) => duck.bundled)!
    expect(await host.get("reader")).toEqual(user)
    expect(await host.get(other.id)).toEqual(other)
    expect(bundled.id).not.toBe(other.id)
    const restarted = await install(shipped)
    expect(await restarted.list()).toHaveLength(3)
    expect(await restarted.getVersioned(bundled.id)).toEqual({ spec: bundled, version: 1 })
  })

  test("rejects path-like IDs or skills in a direct save", async () => {
    const { registry } = fixture()
    for (const invalid of [{ ...shipped, id: "../private" }, { ...shipped, skills: ["../private"] }]) {
      await expect(registry.save(invalid)).rejects.toMatchObject({ code: "invalid-settings" })
    }
    expect(await registry.list()).toEqual([])
  })

  test("rejects malformed or duplicate sources before any new duck is saved", async () => {
    const { registry, install } = fixture()
    for (const invalid of [shipped, { ...shipped, id: "new", bundled: true as const },
      { ...shipped, id: "../other" }, duckSpec({ id: "not-shipped" })]) {
      await expect(install(shipped, invalid)).rejects.toThrow()
      expect(await registry.list()).toEqual([])
    }
  })
})

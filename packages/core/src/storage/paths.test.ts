import { describe, expect, test } from "bun:test"

import { resolvePaths } from "./paths"

describe("resolvePaths", () => {
  test("lays out one data folder, wherever the composition root put it", () => {
    const dir = "/tmp/DUCC"
    const paths = resolvePaths(dir)
    expect(paths.dataDir).toBe(dir)
    expect(paths.database).toBe("/tmp/DUCC/duck.db")
    expect(paths.lock).toBe("/tmp/DUCC/duck.lock")
    expect(paths.skills).toBe("/tmp/DUCC/skills")
    expect(paths.plugins).toBe("/tmp/DUCC/plugins")
    expect(paths.ducks).toBe("/tmp/DUCC/ducks")
    expect(paths.rooms).toBe("/tmp/DUCC/rooms")
    expect(paths.market).toBe("/tmp/DUCC/market")
    expect(paths.pub).toBe("/tmp/DUCC/pub")
    expect(paths.pictures).toBe("/tmp/DUCC/pictures")
    expect(paths.configDir).toBe("/tmp/DUCC/config")
    expect(paths.settingsFile).toBe("/tmp/DUCC/config/settings.json")
  })

  test("the config folder is the one the caller names, and the settings file is in it", () => {
    const paths = resolvePaths("/tmp/DUCC", "/home/u/.config/ducc")
    expect(paths.configDir).toBe("/home/u/.config/ducc")
    expect(paths.settingsFile).toBe("/home/u/.config/ducc/settings.json")
    expect(paths.database).toBe("/tmp/DUCC/duck.db")
  })

  test("flattens the folder it is handed, so the layout never carries a relative segment", () => {
    const paths = resolvePaths("/tmp/duck/../duck/data/")
    expect(paths.dataDir).toBe("/tmp/duck/data")
    expect(paths.database).toBe("/tmp/duck/data/duck.db")
  })
})

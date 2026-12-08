import { describe, expect, test } from "bun:test"

import { resolvePaths } from "./paths"

describe("resolvePaths", () => {
  test("lays out one data folder, wherever the composition root put it", () => {
    const dir = "/tmp/Duck Legion"
    const paths = resolvePaths(dir)
    expect(paths.dataDir).toBe(dir)
    expect(paths.database).toBe("/tmp/Duck Legion/duck.db")
    expect(paths.lock).toBe("/tmp/Duck Legion/duck.lock")
    expect(paths.skills).toBe("/tmp/Duck Legion/skills")
    expect(paths.plugins).toBe("/tmp/Duck Legion/plugins")
    expect(paths.ducks).toBe("/tmp/Duck Legion/ducks")
    expect(paths.rooms).toBe("/tmp/Duck Legion/rooms")
    expect(paths.market).toBe("/tmp/Duck Legion/market")
    expect(paths.pub).toBe("/tmp/Duck Legion/pub")
    expect(paths.configDir).toBe("/tmp/Duck Legion/config")
    expect(paths.settingsFile).toBe("/tmp/Duck Legion/config/settings.json")
  })

  test("the config folder is the one the caller names, and the settings file is in it", () => {
    const paths = resolvePaths("/tmp/Duck Legion", "/home/u/.config/ducc")
    expect(paths.configDir).toBe("/home/u/.config/ducc")
    expect(paths.settingsFile).toBe("/home/u/.config/ducc/settings.json")
    expect(paths.database).toBe("/tmp/Duck Legion/duck.db")
  })

  test("flattens the folder it is handed, so the layout never carries a relative segment", () => {
    const paths = resolvePaths("/tmp/duck/../duck/data/")
    expect(paths.dataDir).toBe("/tmp/duck/data")
    expect(paths.database).toBe("/tmp/duck/data/duck.db")
  })
})

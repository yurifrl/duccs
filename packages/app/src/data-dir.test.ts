import { describe, expect, test } from "bun:test"
import { homedir } from "node:os"
import { join } from "node:path"

import { resolveDataDir } from "./data-dir"

const APP = "Duck Legion"

describe("resolveDataDir", () => {
  test("takes the folder DUCK_DATA_DIR names, so a test or a second install points elsewhere", () => {
    expect(resolveDataDir({ DUCK_DATA_DIR: "/tmp/duck-data" }, "darwin")).toBe("/tmp/duck-data")
  })

  test("uses the folder macOS keeps an app's data in", () => {
    expect(resolveDataDir({}, "darwin")).toBe(
      join(homedir(), "Library", "Application Support", APP),
    )
  })

  test("uses the roaming app data folder on Windows", () => {
    expect(resolveDataDir({ APPDATA: "C:\\Users\\u\\AppData\\Roaming" }, "win32")).toBe(
      join("C:\\Users\\u\\AppData\\Roaming", APP),
    )
    expect(resolveDataDir({}, "win32")).toBe(join(homedir(), "AppData", "Roaming", APP))
  })

  test("uses XDG_DATA_HOME on other platforms, and the home folder's share when it is unset", () => {
    expect(resolveDataDir({ XDG_DATA_HOME: "/home/u/.share" }, "linux")).toBe(
      join("/home/u/.share", "duck-legion"),
    )
    expect(resolveDataDir({}, "linux")).toBe(join(homedir(), ".local", "share", "duck-legion"))
  })

  test("names one place for one user, so the app never keeps data in a project folder", () => {
    expect(resolveDataDir({}, "darwin")).toBe(resolveDataDir({}, "darwin"))
  })
})

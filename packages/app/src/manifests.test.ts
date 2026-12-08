import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { repoRoot } from "./compose"

/**
 * Where the app believes it is (F25): the root it derives must answer the
 * checkout it was started from, because the bundled plugins and the web build
 * are found beside it. Whatever a fix derives the root from — this file's own
 * path, an env var, an argument — a source run has to land here.
 */
describe("the checkout layout the app assumes (F25)", () => {
  test("repoRoot answers the checkout the app was started from", () => {
    expect(existsSync(join(repoRoot(), "package.json"))).toBe(true)
    const manifest = readFileSync(join(repoRoot(), "package.json"), "utf8")
    expect(Array.isArray(JSON.parse(manifest).workspaces)).toBe(true)
    expect(existsSync(join(repoRoot(), "plugins", "watcher", "plugin.json"))).toBe(true)
  })
})

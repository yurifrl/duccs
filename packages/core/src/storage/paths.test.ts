import { describe, expect, test } from "bun:test"

import { resolvePaths } from "./paths"

describe("resolvePaths", () => {
  test("returns all ProjectPaths fields", () => {
    const paths = resolvePaths("/tmp/test-duck-project")
    // Every field ProjectPathsSchema requires
    expect(paths.root).toBe("/tmp/test-duck-project")
    expect(paths.dataDir).toBe("/tmp/test-duck-project/.rubber-duck")
    expect(paths.database).toBe("/tmp/test-duck-project/.rubber-duck/duck.db")
    expect(paths.lock).toBe("/tmp/test-duck-project/.rubber-duck/duck.lock")
    expect(paths.skills).toBe("/tmp/test-duck-project/.rubber-duck/skills")
    expect(paths.plugins).toBe("/tmp/test-duck-project/.rubber-duck/plugins")
    expect(paths.ducks).toBe("/tmp/test-duck-project/.rubber-duck/ducks")
    expect(paths.rooms).toBe("/tmp/test-duck-project/.rubber-duck/rooms")
    expect(paths.market).toBe("/tmp/test-duck-project/.rubber-duck/market")
    expect(paths.pub).toBe("/tmp/test-duck-project/.rubber-duck/pub")
    expect(paths.settingsFile).toBe("/tmp/test-duck-project/.rubber-duck/settings.json")
  })
})
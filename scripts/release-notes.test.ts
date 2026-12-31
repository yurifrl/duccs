import { describe, expect, test } from "bun:test"
import { releaseNotes } from "./release-notes"

describe("release notes from commits", () => {
  test("commits are grouped by their type, in a fixed order, under the release they follow", () => {
    const notes = releaseNotes([
      { sha: "a1", subject: "fix(web): keep the draft on reload" },
      { sha: "b2", subject: "feat(market): install plugins from remote sources" },
      { sha: "c3", subject: "chore(tests): move the duck cases" },
      { sha: "d4", subject: "feat!: drop the old socket" },
      { sha: "e5", subject: "style: format" },
      { sha: "f6", subject: "wip" },
      { sha: "07", subject: "banana(core): something" },
    ], "v0.2.1")
    expect(notes).toBe([
      "Since `v0.2.1`:",
      "",
      "**Features**",
      "- b2 market: install plugins from remote sources",
      "- d4 drop the old socket",
      "",
      "**Fixes**",
      "- a1 web: keep the draft on reload",
      "",
      "**Maintenance**",
      "- c3 tests: move the duck cases",
      "- e5 format",
      "",
      "**Other**",
      "- f6 wip",
      "- 07 core: something",
      "",
    ].join("\n"))
  })

  test("a first release has nothing to follow, and an empty range says so", () => {
    expect(releaseNotes([{ sha: "a1", subject: "docs: say what it does" }])).toBe("**Docs**\n- a1 say what it does\n")
    expect(releaseNotes([], "v0.2.1")).toBe("No changes since `v0.2.1`.\n")
    expect(releaseNotes([])).toBe("No changes.\n")
  })
})

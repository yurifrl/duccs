import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { publish } from "./publish"
import { fakePageCore } from "./testing"

/** A duck's /work, with one page in it and one asset beside it. */
function workFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "duck-publish-"))
  writeFileSync(join(folder, "index.html"), "<title>Walk</title><h1>walk</h1>")
  mkdirSync(join(folder, "notes"))
  writeFileSync(join(folder, "notes", "app.css"), "h1{color:#2e6a4e}")
  return folder
}

describe("publish", () => {
  test("publishes the duck's folder as a new html surface in the message", async () => {
    const folder = workFolder()
    const core = fakePageCore()
    const result = await publish.execute({}, core.context({ mounts: { "/work": folder } }))

    expect(result.part?.type).toBe("data-surface")
    const written = core.versions.at(0)
    expect(written?.surface.renderer).toBe("html")
    expect(written?.surface.placement).toBe("inline")
    expect(written?.surface.title).toBe("Walk")
    expect(written?.source).toEqual({
      "index.html": "<title>Walk</title><h1>walk</h1>",
      "notes/app.css": "h1{color:#2e6a4e}",
    })
    expect(core.published.get(`${written?.surface.id}/v1`)?.["notes/app.css"]).toBe(
      "h1{color:#2e6a4e}",
    )
  })

  test("a second publish in the same placement is the next version of that surface", async () => {
    const folder = workFolder()
    const core = fakePageCore()
    const ctx = core.context({ mounts: { "/work": folder } })

    await publish.execute({}, ctx)
    const second = await publish.execute({ title: "Walk again" }, ctx)

    expect(core.versions.length).toBe(2)
    expect(core.versions[1]?.surface.id).toBe(core.versions[0]?.surface.id)
    expect(core.versions[1]?.surface.version).toBe(2)
    expect(core.published.get(`${core.versions[1]?.surface.id}/v2`)?.["index.html"]).toContain("walk")
    expect(second.part).toEqual({
      type: "data-surface",
      data: { surfaceId: core.versions[1]?.surface.id, version: 2 },
    })
  })

  test("a tab publish is its own surface, so the tab keeps its own page", async () => {
    const folder = workFolder()
    const core = fakePageCore()
    const ctx = core.context({ mounts: { "/work": folder } })

    await publish.execute({}, ctx)
    await publish.execute({ placement: "tab", title: "Published" }, ctx)

    expect(core.versions.length).toBe(2)
    expect(core.versions[1]?.surface.id).not.toBe(core.versions[0]?.surface.id)
    expect(core.versions[1]?.surface.placement).toBe("tab")
  })

  test("refuses a duck with no /work folder", async () => {
    const result = await publish.execute({}, fakePageCore().context())
    expect(result.output).toContain("/work")
    expect(result.part).toBeUndefined()
  })

  test("refuses a folder with no index.html, naming what it holds", async () => {
    const folder = mkdtempSync(join(tmpdir(), "duck-publish-"))
    writeFileSync(join(folder, "page.html"), "<h1>not the entry</h1>")
    const core = fakePageCore()
    const result = await publish.execute({}, core.context({ mounts: { "/work": folder } }))

    expect(result.output).toContain("no index.html")
    expect(result.output).toContain("page.html")
    expect(core.versions.length).toBe(0)
  })

  test("refuses a path that leaves the mount", async () => {
    const core = fakePageCore()
    const result = await publish.execute(
      { path: "../../etc" },
      core.context({ mounts: { "/work": workFolder() } }),
    )

    expect(result.output).toContain("outside /work")
    expect(core.versions.length).toBe(0)
  })
})

import { describe, expect, test } from "bun:test"
import { MAX_DIFF_FILE_BYTES } from "@duck/contracts"

import { fakePageCore } from "./testing"
import { writePage } from "./write-page"

describe("write_page", () => {
  test("shows HTML a duck wrote, as an html surface in the message", async () => {
    const core = fakePageCore()
    const html = "<title>Walk</title><h1 id=x>one step</h1>"
    const result = await writePage.execute({ html }, core.context())

    expect(result.part?.type).toBe("data-surface")
    const written = core.versions.at(0)
    expect(written?.surface.renderer).toBe("html")
    expect(written?.surface.placement).toBe("inline")
    expect(written?.surface.title).toBe("Walk")
    expect(core.published.get(`${written?.surface.id}/v1`)).toEqual({ "index.html": html })
  })

  test("needs no mount, so a duck without /work can still show a page", async () => {
    const core = fakePageCore()
    const result = await writePage.execute({ html: "<h1>hi</h1>" }, core.context())
    expect(result.part?.type).toBe("data-surface")
  })

  test("refuses an empty page rather than publishing a blank frame", async () => {
    const core = fakePageCore()
    const result = await writePage.execute({ html: "   \n" }, core.context())
    expect(result.output).toContain("empty")
    expect(core.versions.length).toBe(0)
  })

  test("refuses a page over the size a published file may carry", async () => {
    const core = fakePageCore()
    const result = await writePage.execute(
      { html: "a".repeat(MAX_DIFF_FILE_BYTES + 1) },
      core.context(),
    )
    expect(result.output).toContain("at most 1 MB")
    expect(core.versions.length).toBe(0)
  })
})

test("duplicate page titles create independent pages and edits use the returned id", async () => {
  const core = fakePageCore()
  const ctx = core.context()
  const args = { placement: "tab", title: "Notes", html: "<p>Hello</p>" }
  await Promise.all([writePage.execute(args, ctx), writePage.execute(args, ctx)])
  const [a, b] = core.versions
  expect(a?.surface.id).not.toBe(b?.surface.id)
  const edit = { surfaceId: a?.surface.id, html: "<p>Edited</p>" }
  await Promise.all([
    writePage.execute(edit, { ...ctx, duckId: "other" }),
    writePage.execute(edit, { ...ctx, roomId: "other" }),
  ])
  expect(core.versions).toHaveLength(2)
  await writePage.execute(edit, ctx)
  expect(core.versions[2]?.surface.id).toBe(a?.surface.id)
  expect(core.versions[2]?.surface.version).toBe(2)
})

test("an HTML grant supplies the omitted title of a new tab", async () => {
  const core = fakePageCore()
  const ctx = core.context({ config: { pageTitle: "sketch" } })
  await writePage.execute({ placement: "tab", html: "<title>Body title</title>" }, ctx)
  expect(core.versions[0].surface).toMatchObject({ title: "sketch", producerId: "html", titleOrigin: "grant" })
})

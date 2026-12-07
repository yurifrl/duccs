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

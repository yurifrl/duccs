import { describe, expect, test } from "bun:test"

import { createShowPage } from "./show-page"
import { siteCore } from "./testing"

const PAGE = "<html><head><title>GET /walk</title></head><body><p>one step at a time</p></body></html>"

const never = async (url: string): Promise<string> => {
  throw new Error(`unexpected fetch of ${url}`)
}

describe("show_page", () => {
  test("frames a page of the configured site in the message", async () => {
    const core = siteCore({ site: "https://walk.example" })
    const result = await createShowPage(never).execute({ path: "/docs/walk" }, core.context())

    expect(result.part?.type).toBe("data-surface")
    const written = core.versions.at(0)
    expect(written?.surface.renderer).toBe("html")
    expect(written?.surface.placement).toBe("inline")
    // A site surface stores no bytes: the frame is the address it lives at, and the
    // origin the client's own policy allows, so the page is drawn where it is (§6).
    expect(written?.surface.frame).toEqual({
      url: "https://walk.example/docs/walk",
      allow: "https://walk.example",
    })
    expect(written?.source).toBeNull()
    expect(core.published.size).toBe(0)
  })

  test("refuses a page on another host", async () => {
    const core = siteCore({ site: "https://walk.example" })
    const result = await createShowPage(never).execute(
      { path: "https://elsewhere.example/docs/walk" },
      core.context(),
    )

    expect(result.output).toContain("this duck's own site only")
    expect(result.part).toBeUndefined()
    expect(core.versions.length).toBe(0)
  })

  test("a page the config marks as text is quoted, not framed", async () => {
    const read = async (url: string): Promise<string> => {
      expect(url).toBe("https://walk.example/docs/walk")
      return PAGE
    }
    const core = siteCore({ site: "https://walk.example", embedPattern: "^/docs/" })
    const result = await createShowPage(read).execute({ path: "/docs/walk" }, core.context())

    expect(result.part).toBeUndefined()
    expect(result.output).toContain("https://walk.example/docs/walk")
    expect(result.output).toContain("one step at a time")
    expect(core.versions.length).toBe(0)
  })
})

test("a Website tab uses its own grant while an inline page keeps the path title", async () => {
  const core = siteCore({ site: "https://walk.example", pageTitle: "Guide" })
  const tool = createShowPage(never)
  await tool.execute({ path: "/docs/walk", placement: "tab" }, core.context())
  await tool.execute({ path: "/docs/other", placement: "tab", title: "Mine" }, core.context())
  await tool.execute({ path: "/docs/walk" }, core.context())
  expect(core.versions[0].surface).toMatchObject({ producerId: "website", titleOrigin: "grant", title: "Guide" })
  expect(core.versions[1].surface).toMatchObject({ producerId: "website", titleOrigin: "explicit", title: "Mine" })
  expect(core.versions[2].surface.title.toLowerCase()).toContain("walk")
  expect(core.versions[2].surface.titleOrigin).toBeUndefined()
})

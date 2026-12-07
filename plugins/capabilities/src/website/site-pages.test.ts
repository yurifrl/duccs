import { describe, expect, test } from "bun:test"

import { fakePageCore } from "../html/testing"
import { createSitePages } from "./site-pages"
import { siteCore } from "./testing"

const SITEMAP = `<?xml version="1.0"?>
<urlset>
  <url><loc>https://walk.example/docs/walk</loc></url>
  <url><loc>https://walk.example/docs/run?x=1</loc></url>
</urlset>`

function walkCore(config: unknown) {
  return siteCore({ site: "https://walk.example", ...(config as object) })
}

describe("site_pages", () => {
  test("reads the site's sitemap through the injected fetch and names each page", async () => {
    const read = async (url: string): Promise<string> => {
      expect(url).toBe("https://walk.example/sitemap.xml")
      return SITEMAP
    }
    const core = walkCore({ pages: { "/start": "Start here" } })
    const result = await createSitePages(read).execute({}, core.context())

    expect(result.output).toContain("/start — Start here")
    expect(result.output).toContain("/docs/walk — walk")
    expect(result.output).toContain("3 pages")
  })

  test("the config's titles win over names read from the path", async () => {
    const read = async (): Promise<string> => SITEMAP
    const core = walkCore({ pages: { "/docs/walk": "GET /walk" } })
    const result = await createSitePages(read).execute({}, core.context())

    expect(result.output).toContain("/docs/walk — GET /walk")
  })

  test("a site with no sitemap and no config pages lists nothing, and says so", async () => {
    const read = async (): Promise<string> => {
      throw new Error("404")
    }
    const core = walkCore({})
    const result = await createSitePages(read).execute({}, core.context())

    expect(result.output).toContain("lists no pages")
  })

  test("keeps the list it read, and reads it again only when the config changes", async () => {
    let reads = 0
    const read = async (): Promise<string> => {
      reads += 1
      return SITEMAP
    }
    const tool = createSitePages(read)
    const duck = walkCore({ pages: { "/start": "Start here" } })
    await tool.execute({}, duck.context())
    await tool.execute({}, duck.context())
    expect(reads).toBe(1)

    // The store is the duck's, not the tool's: a duck whose config changed reads again.
    await tool.execute({}, walkCore({ pages: { "/start": "Begin" } }).context())
    expect(reads).toBe(2)
  })

  test("refuses a duck that has the tool but no website capability", async () => {
    const core = fakePageCore()
    await expect(createSitePages(async () => "").execute({}, core.context())).rejects.toThrow(
      "no website capability",
    )
  })
})

import { describe, expect, test } from "bun:test"

import { fakePageCore } from "../html/testing"
import { fetchText } from "./site"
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

/**
 * The website tools' real network call (F14): `fetchText` hands the platform a
 * bare `fetch(url)` — no timeout, no redirect policy — while the docs tools'
 * sibling passes both. Pinning the call shape is what a fix has to change.
 */
describe("fetchText (F14)", () => {
  test("asks the network with no timeout and no redirect policy", async () => {
    const real = globalThis.fetch
    const inits: Array<RequestInit | undefined> = []
    globalThis.fetch = ((_url: string, init?: RequestInit) => {
      inits.push(init)
      return Promise.resolve(new Response("page", { status: 200 }))
    }) as typeof fetch
    try {
      expect(await fetchText("https://walk.example/docs/walk")).toBe("page")
      // A bare call: nothing to abort it, and no word on how a redirect is treated.
      expect(inits).toEqual([undefined])
    } finally {
      globalThis.fetch = real
    }
  })
})

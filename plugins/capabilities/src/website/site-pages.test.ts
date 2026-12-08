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
 * The website tools' real network call: a page comes back as its words, and a
 * non-2xx answer is a failure that names the address and the status. How the
 * call is bounded is a fix's business (§F14); what a duck sees is these two.
 */
describe("fetchText", () => {
  test("answers a page with its words, and a non-2xx answer with a failure naming both", async () => {
    const real = globalThis.fetch
    globalThis.fetch = (() =>
      Promise.resolve(new Response("page", { status: 200 }))) as unknown as typeof fetch
    try {
      expect(await fetchText("https://walk.example/docs/walk")).toBe("page")
    } finally {
      globalThis.fetch = real
    }

    globalThis.fetch = (() =>
      Promise.resolve(new Response("gone", { status: 404 }))) as unknown as typeof fetch
    try {
      await expect(fetchText("https://walk.example/docs/gone")).rejects.toThrow(
        "https://walk.example/docs/gone answered 404.",
      )
    } finally {
      globalThis.fetch = real
    }
  })

  test("asks within the policy both read tools share: redirects followed, and a wait that ends", async () => {
    const real = globalThis.fetch
    let asked: { redirect?: RequestInit["redirect"]; signal?: AbortSignal | null } | undefined
    globalThis.fetch = ((_url: string, init: RequestInit) => {
      asked = { redirect: init.redirect, signal: init.signal }
      return Promise.resolve(new Response("page", { status: 200 }))
    }) as unknown as typeof fetch
    try {
      expect(await fetchText("https://walk.example/docs/walk")).toBe("page")
    } finally {
      globalThis.fetch = real
    }

    // One page is one bounded read whichever tool asked: the timeout and the redirect policy live
    // in the helper the two callers share, so neither can drift out of it (§F14).
    expect(asked?.redirect).toBe("follow")
    expect(asked?.signal).toBeInstanceOf(AbortSignal)
    expect(asked?.signal?.aborted).toBe(false)
  })
})

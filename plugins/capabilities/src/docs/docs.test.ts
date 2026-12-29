import { describe, expect, test } from "bun:test"
import { DOC_CACHE_MAX_PAGES, DOC_CACHE_TTL_MS, MAX_TOOL_OUTPUT_BYTES, type Capability, type Tool } from "@duck/contracts"

import { callContext, fakeCore } from "../test-support"
import { type DocsFetch, createDocCache, fetchHtml } from "./cache"
import { createDocsCapability } from "./index"

const PAGE =
  "<html><head><title>Configure a source</title></head><body>" +
  "<p>Each source is a documentation site the duck may read.</p></body></html>"

const QUOTE = "Each source is a documentation site the duck may read."

/** A capability over a cache a test controls, so a page is a fixture and time is a number. */
function docsWith(fetch: DocsFetch, now: () => number = () => 0): Capability {
  return createDocsCapability(createDocCache({ fetch, now }))
}

/** One tool of a capability, by the name the model calls it by. */
function toolOf(capability: Capability, name: string): Tool {
  const found = capability.tools.find((candidate) => candidate.name === name)
  if (found === undefined) throw new Error(`no ${name} in ${capability.id}`)
  return found
}

/** The context a duck granted `sources` runs a call in. */
function ctxWith(sources: string[]) {
  return callContext(fakeCore(), { config: { sources } })
}

/** A fetch that must not happen: any test reaching it is asking the wrong tool for a page. */
const never: DocsFetch = async () => {
  throw new Error("this test does not read the network")
}

describe("docs_fetch", () => {
  test("refuses a duck whose grant names no sources", async () => {
    const result = await toolOf(docsWith(never), "docs_fetch").execute(
      { url: "https://docs.example.com/page" },
      callContext(fakeCore()),
    )

    expect(result.part).toBeUndefined()
    expect(result.output).toContain("no documentation sources")
  })

  test("refuses an address outside the configured sources, and one that only looks like them", async () => {
    const fetch = toolOf(docsWith(never), "docs_fetch")
    const ctx = ctxWith(["https://docs.example.com"])

    const elsewhere = await fetch.execute({ url: "https://example.com/docs/page" }, ctx)
    expect(elsewhere.output).toContain("not under one of this duck's documentation sources")
    expect(elsewhere.output).toContain("docs.example.com")

    const lookalike = await fetch.execute({ url: "https://docs.example.com.evil/page" }, ctx)
    expect(lookalike.output).toContain("not under one of this duck's documentation sources")
  })

  test("a source with a path covers that subtree and nothing beside it", async () => {
    const fetch: DocsFetch = async () => PAGE
    const read = toolOf(docsWith(fetch), "docs_fetch")
    const ctx = ctxWith(["https://example.com/docs"])

    const below = await read.execute({ url: "https://example.com/docs/page" }, ctx)
    expect(below.output).toContain(QUOTE)

    const beside = await read.execute({ url: "https://example.com/blog/page" }, ctx)
    expect(beside.output).toContain("not under one of this duck's documentation sources")
  })

  test("a source that names a place in a page covers the whole page, and no other", async () => {
    const read = toolOf(docsWith(async () => PAGE), "docs_fetch")
    const ctx = ctxWith(["https://example.com/ref/spec#For_statements"])

    for (const url of ["https://example.com/ref/spec", "https://example.com/ref/spec#For_range"]) {
      expect((await read.execute({ url }, ctx)).output).toContain(QUOTE)
    }
    const beside = await read.execute({ url: "https://example.com/ref/mem" }, ctx)
    expect(beside.output).toContain("not under one of this duck's documentation sources")
  })

  test("a page too long for one read lists its sections, and reads from the one an address names", async () => {
    const long = `<h2 id="first">First</h2><p>${"a ".repeat(MAX_TOOL_OUTPUT_BYTES)}</p><h2 id="last">Last</h2><p>the end</p>`
    let fetched = 0
    const read = toolOf(docsWith(async () => (fetched++, long)), "docs_fetch")
    const ctx = ctxWith(["https://docs.example.com"])
    const at = async (url: string) => (await read.execute({ url }, ctx)).output

    const whole = await at("https://docs.example.com/page")
    expect(whole).toContain("#first #last")
    expect(whole).not.toContain("the end")

    const last = await at("https://docs.example.com/page#last")
    expect(last).toBe("https://docs.example.com/page#last\n\nLast the end")
    expect(await at("https://docs.example.com/page#gone")).toContain("There is no section #gone")
    // Not valid percent-encoding: a section the page does not have, rather than a failed tool.
    expect(await at("https://docs.example.com/page#%E0%A4%A")).toContain("There is no section #%E0%A4%A")
    expect(fetched).toBe(1)
  })

  test("fetches the very address it allowed, so a fragment cannot walk out of a source", async () => {
    const fetched: string[] = []
    const read = toolOf(docsWith(async (url) => (fetched.push(url), PAGE)), "docs_fetch")

    await read.execute({ url: "https://example.com/docs/.. #x" }, ctxWith(["https://example.com/docs"]))

    // `..` then a space is a folder name. Trimmed, it would be the parent of the source.
    expect(fetched).toEqual(["https://example.com/docs/..%20"])
  })

  test("reads a configured page and turns its HTML into text", async () => {
    const fetch: DocsFetch = async () => PAGE
    const result = await toolOf(docsWith(fetch), "docs_fetch").execute(
      { url: "https://docs.example.com/page" },
      ctxWith(["https://docs.example.com"]),
    )

    expect(result.output).toContain("Configure a source — https://docs.example.com/page")
    expect(result.output).toContain(QUOTE)
    expect(result.output).not.toContain("<p>")
  })

  test("reads the same page once while the cache is warm", async () => {
    let calls = 0
    const fetch: DocsFetch = async () => {
      calls += 1
      return PAGE
    }
    const read = toolOf(docsWith(fetch), "docs_fetch")
    const ctx = ctxWith(["https://docs.example.com"])

    await read.execute({ url: "https://docs.example.com/page" }, ctx)
    await read.execute({ url: "https://docs.example.com/page" }, ctx)

    expect(calls).toBe(1)
  })

  test("reads a page once across a restart, because the store keeps it", async () => {
    let calls = 0
    const fetch: DocsFetch = async () => {
      calls += 1
      return PAGE
    }
    const ctx = ctxWith(["https://docs.example.com"])

    // A restart builds the capability again; the pages outlive it in the plugin's state.
    await toolOf(docsWith(fetch), "docs_fetch").execute({ url: "https://docs.example.com/page" }, ctx)
    await toolOf(docsWith(fetch), "docs_fetch").execute({ url: "https://docs.example.com/page" }, ctx)

    expect(calls).toBe(1)
  })

  test("keeps the newest pages and drops the oldest once the cache is full", async () => {
    let calls = 0
    const fetch: DocsFetch = async () => {
      calls += 1
      return PAGE
    }
    const read = toolOf(docsWith(fetch), "docs_fetch")
    const ctx = ctxWith(["https://docs.example.com"])
    const url = (page: number) => `https://docs.example.com/page-${page}`

    for (let page = 1; page <= DOC_CACHE_MAX_PAGES + 1; page += 1) {
      await read.execute({ url: url(page) }, ctx)
    }
    await read.execute({ url: url(DOC_CACHE_MAX_PAGES + 1) }, ctx)
    await read.execute({ url: url(1) }, ctx)

    expect(calls).toBe(DOC_CACHE_MAX_PAGES + 2)
  })

  test("reads a page again once the cache has aged out", async () => {
    let calls = 0
    let clock = 0
    const fetch: DocsFetch = async () => {
      calls += 1
      return PAGE
    }
    const read = toolOf(
      docsWith(fetch, () => clock),
      "docs_fetch",
    )
    const ctx = ctxWith(["https://docs.example.com"])

    await read.execute({ url: "https://docs.example.com/page" }, ctx)
    clock += DOC_CACHE_TTL_MS
    await read.execute({ url: "https://docs.example.com/page" }, ctx)

    expect(calls).toBe(2)
  })

  test("says what failed when the page cannot be read", async () => {
    const fetch: DocsFetch = async () => {
      throw new Error("404 Not Found")
    }
    const result = await toolOf(docsWith(fetch), "docs_fetch").execute(
      { url: "https://docs.example.com/gone" },
      ctxWith(["https://docs.example.com"]),
    )

    expect(result.output).toContain("https://docs.example.com/gone")
    expect(result.output).toContain("404 Not Found")
  })
})

describe("docs_quote", () => {
  test("returns the source block with the exact quote and its address", async () => {
    const url = "https://docs.example.com/page"
    const result = await toolOf(docsWith(never), "docs_quote").execute(
      { url, quote: QUOTE },
      ctxWith(["https://docs.example.com"]),
    )

    expect(result.part).toEqual({
      type: "data-source",
      data: { domain: "docs.example.com", path: "/page", url, quote: QUOTE },
    })
    expect(result.output).toContain(url)
  })

  test("refuses to cite a page the duck may not read", async () => {
    const result = await toolOf(docsWith(never), "docs_quote").execute(
      { url: "https://example.com/docs/page", quote: QUOTE },
      ctxWith(["https://docs.example.com"]),
    )

    expect(result.part).toBeUndefined()
    expect(result.output).toContain("not under one of this duck's documentation sources")
  })
})

describe("the docs prompt", () => {
  test("names the hosts the duck may read", () => {
    const capability = docsWith(never)
    const text =
      typeof capability.promptSection === "function"
        ? capability.promptSection({ sources: ["https://docs.example.com", "https://react.dev/reference"] })
        : capability.promptSection

    expect(text).toContain("docs.example.com")
    expect(text).toContain("react.dev")
  })

  test("says a duck with no sources cannot read one, and survives an unparsed config", () => {
    const capability = docsWith(never)
    const text =
      typeof capability.promptSection === "function" ? capability.promptSection({}) : capability.promptSection

    expect(text).toContain("no documentation sources")
  })
})

/**
 * The docs tools' real network call: a page comes back as its words, and a
 * non-2xx answer is a failure rather than a page. A fix may change how the call
 * is bounded (§F14), and these two answers stay what a duck sees either way.
 */
describe("fetchHtml", () => {
  test("answers a page with its words, and a non-2xx answer with a failure", async () => {
    const real = globalThis.fetch
    globalThis.fetch = (() =>
      Promise.resolve(new Response(PAGE, { status: 200 }))) as unknown as typeof fetch
    try {
      expect(await fetchHtml("https://docs.example.com/page")).toContain("Configure a source")
    } finally {
      globalThis.fetch = real
    }

    const gone = () => Promise.resolve(new Response("gone", { status: 500 }))
    globalThis.fetch = gone as unknown as typeof fetch
    try {
      await expect(fetchHtml("https://docs.example.com/page")).rejects.toThrow("500")
    } finally {
      globalThis.fetch = real
    }
  })
})

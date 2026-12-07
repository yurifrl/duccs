import { DOC_CACHE_MAX_PAGES, DOC_CACHE_TTL_MS, DOC_FETCH_TIMEOUT_MS, type StatePort } from "@duck/contracts"

import { htmlToText } from "./html-to-text"

/** A page as the docs tools keep it: the address it answered for, its heading, and its words. */
export interface FetchedDoc {
  url: string
  title?: string
  text: string
}

/** What a read gives back: the page, or the one line saying why there is none (§5). */
export type DocRead = { page: FetchedDoc } | { error: string }

/** The network one read needs: an address in, the page's HTML out, a throw when it fails (§5). */
export type DocsFetch = (url: string) => Promise<string>

/**
 * What the cache reads through and times by. Both are seams a test fills in, so a page is a
 * fixture instead of the network and time is a number instead of the clock.
 */
export interface DocCacheOptions {
  fetch?: DocsFetch
  now?: () => number
}

/**
 * The cache `docs_fetch` reads through: a page read twice within the window is fetched once. The
 * pages live in the plugin's own `services.state`, so a restart that reopens the room reads the
 * page it read before instead of the network (§2, §5).
 */
export interface DocCache {
  read(url: string, state: StatePort): Promise<DocRead>
}

/** One cached page with the moment it was read, which is what the window and the trim go by. */
interface Held {
  at: number
  page: FetchedDoc
}

/** The state key one address lives under; the address itself, so a list of keys names them. */
function keyOf(url: string): string {
  return `doc/${url}`
}

/**
 * The real network: one GET, and a non-2xx answer is a failure rather than a page (§5). Redirects
 * are followed, so a source that moved a page still answers; the address the duck asked for stays
 * the one the read reports, because that is the address it will cite.
 */
export const fetchHtml: DocsFetch = async (url) => {
  const response = await globalThis.fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(DOC_FETCH_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`.trim())
  return await response.text()
}

/** The page cache: a window in `services.state`, with the oldest page dropped once it is full. */
export function createDocCache(options: DocCacheOptions = {}): DocCache {
  const { fetch = fetchHtml, now = Date.now } = options
  /** Reads in flight, so two calls for one address while it resolves share the one request. */
  const flights = new Map<string, Promise<DocRead>>()

  async function store(state: StatePort, url: string, page: FetchedDoc): Promise<void> {
    await state.set(keyOf(url), { at: now(), page })
    const held = await state.list<Held>("doc/")
    if (held.length <= DOC_CACHE_MAX_PAGES) return
    held.sort((left, right) => left.value.at - right.value.at)
    for (const extra of held.slice(0, held.length - DOC_CACHE_MAX_PAGES)) await state.delete(extra.key)
  }

  async function load(state: StatePort, url: string): Promise<DocRead> {
    let html: string
    try {
      html = await fetch(url)
    } catch (error) {
      return { error: `cannot read ${url}: ${error instanceof Error ? error.message : String(error)}` }
    }

    const { title, text } = htmlToText(html)
    if (text === "") {
      return { error: `${url} has no readable text — the page is empty or drawn by scripts.` }
    }

    const page: FetchedDoc = title === undefined ? { url, text } : { url, title, text }
    await store(state, url, page)
    return { page }
  }

  return {
    async read(url, state) {
      const held = await state.get<Held>(keyOf(url))
      if (held !== undefined) {
        if (now() - held.at < DOC_CACHE_TTL_MS) return { page: held.page }
        await state.delete(keyOf(url))
      }

      const running = flights.get(url)
      if (running !== undefined) return await running

      const flight = load(state, url).finally(() => flights.delete(url))
      flights.set(url, flight)
      return await flight
    },
  }
}

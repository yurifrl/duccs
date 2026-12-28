import { z } from "zod"

/**
 * The `docs` capability's config (§3): the documentation sites a duck may read. The addresses are
 * data on the duck's spec, so a duck that knows React's docs is an ordinary duck with this
 * capability switched on — the code never names a site.
 */
export const DocsCapabilityConfigSchema = z.object({
  /** Absolute addresses; each covers itself and the pages below it. */
  sources: z.array(z.string().url()),
})

export type DocsCapabilityConfig = z.infer<typeof DocsCapabilityConfigSchema>

/**
 * The sources a call may read (§3). A grant whose config was never filled in, or one that does not
 * match the schema, grants nothing — a duck cannot read a page it was not given an address for,
 * so the safe reading of a broken config is "no sources".
 */
export function docsConfig(config: unknown): DocsCapabilityConfig {
  const parsed = DocsCapabilityConfigSchema.safeParse(config)
  return parsed.success ? parsed.data : { sources: [] }
}

/** The host an address names, or `undefined` when it is not an http(s) address. */
export function hostOf(address: string): string | undefined {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return undefined
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined
  return url.host
}

/**
 * An address as the one string a prefix check compares: absolute, http(s), no trailing slash and no
 * fragment, which names a place within a page and not another page.
 */
function comparable(address: string): string | undefined {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return undefined
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined
  url.hash = ""
  // `new URL("https://a.example")` serializes to `https://a.example/`; the slash is not part of
  // the source, so it goes, or a source with no path would cover nothing below it.
  return url.href.replace(/\/$/, "")
}

/**
 * The configured source an address falls under, or `undefined` (§3). A source covers the address
 * itself and everything below it, cut at a boundary: `https://docs.example.com` covers
 * `https://docs.example.com/page` but not `https://docs.example.com.evil/page`, and a source with
 * a path (`https://example.com/docs`) covers only that subtree.
 */
export function sourceOf(sources: readonly string[], address: string): string | undefined {
  const target = comparable(address)
  if (target === undefined) return undefined

  for (const source of sources) {
    const base = comparable(source)
    if (base === undefined) continue
    if (!target.startsWith(base)) continue
    // The cut is only a boundary when the address ends there or goes below it, so the whole
    // prefix is compared first: slicing alone would let `https://example.com/docs/page` fall
    // under `https://docs.example.com` because the lengths happen to land on a slash.
    const rest = target.slice(base.length)
    if (rest === "" || rest.startsWith("/") || rest.startsWith("?")) return source
  }
}

/** The hosts the sources name, in config order and once each: what the prompt and a refusal say. */
export function hostsOf(sources: readonly string[]): string[] {
  return [...new Set(sources.flatMap((source) => hostOf(source) ?? []))]
}

/**
 * What to say when a docs call may not read `address`, or `undefined` when it may (§3, §5). One
 * copy, so both tools refuse an address in the same words and the model can act on either.
 */
export function docsRefusal(sources: readonly string[], address: string): string | undefined {
  // The decision is made on the hosts that are actually web addresses, so a grant whose entries
  // are all unusable reads as "no sources" instead of listing nothing.
  const hosts = hostsOf(sources)
  if (hosts.length === 0) {
    return "This duck has no documentation sources configured, so it cannot read or cite a page. Add a source address to its docs capability first."
  }
  if (hostOf(address) === undefined) {
    return `"${address}" is not a web address; a documentation source is an absolute http or https URL.`
  }
  if (sourceOf(sources, address) === undefined) {
    return `"${address}" is not under one of this duck's documentation sources — it may read ${hosts.join(", ")}.`
  }
  return undefined
}

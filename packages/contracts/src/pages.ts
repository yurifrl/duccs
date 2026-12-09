/**
 * Where a published page lives (§6): the address it is served at, and the origin
 * that address is on. A page gets an origin of its own, because an origin is what
 * a browser keeps storage and cookies apart by — two pages on one origin would
 * read each other's `localStorage`, and a page on the app's origin would read the
 * app's.
 *
 * The origin is a hostname label on `localhost`, which every browser resolves to
 * the loopback without a DNS lookup: the pages listener binds both loopback
 * families, and `<label>.localhost` reaches it either way.
 */

/**
 * Where one published page version is served, and framed (§6):
 * `${SURFACE_PAGE_PATH}/<roomId>/<surfaceId>/<version>`.
 */
export const SURFACE_PAGE_PATH = "/page"

/** Where one market entry's preview folder is served, before anything is installed (§6, §9). */
export const PREVIEW_PREFIX = "/preview/"

/** The longest label a hostname carries. */
export const MAX_PAGE_LABEL = 63

const BYTES = new TextEncoder()

/**
 * What one part of an identity looks like in a hostname label: `a-z`, `0-9` and
 * `-` survive, and any other byte becomes `-` and two uppercase hex digits. A
 * label carries no uppercase, so an uppercase digit after a `-` is an escape and
 * a lowercase one is the start of a part: the two never read alike.
 */
function escaped(part: string): string {
  let text = ""
  for (const byte of BYTES.encode(part.toLowerCase())) {
    const survives =
      (byte >= 0x61 && byte <= 0x7a) || (byte >= 0x30 && byte <= 0x39) || byte === 0x2d
    text += survives ? String.fromCharCode(byte) : `-${byte.toString(16).padStart(2, "0")}`
  }
  return text
}

/**
 * Sixteen hex digits of an escaped identity, for one too long to be a label: two
 * 32-bit hashes with different constants. A digest can collide where the escape
 * rules cannot, so it is the fallback and not the rule.
 */
function digest(label: string): string {
  let first = 0x811c9dc5
  let second = 0xcbf29ce4
  for (const byte of BYTES.encode(label)) {
    first = Math.imul(first ^ byte, 0x01000193)
    second = Math.imul(second ^ byte, 0x85ebca6b)
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`
}

/**
 * The host one page is served on, from what identifies it (§6): the kind of page
 * it is, then its parts, each escaped to what a label carries and `--` between
 * them, on `localhost`. Room and surface ids are long enough that a duck's page
 * takes the digest, while a preview usually keeps its entry id, which is the
 * readable case. Every version of one surface names the same identity, so a
 * page's storage is its own across the versions it has.
 */
export function pageHost(kind: "page" | "preview", identity: readonly string[]): string {
  const label = [kind, ...identity].map(escaped).join("--")
  return `${label.length <= MAX_PAGE_LABEL ? label : `${kind}--${digest(label)}`}.localhost`
}

/**
 * The address `path` is served at on the page's own origin (§6), at the pages
 * listener's port: an address keeps that port, because the host of a page address
 * is the page's identity, not the listener's.
 */
function pageAddress(pagesOrigin: string, host: string, path: string): string {
  const url = new URL(pagesOrigin)
  url.hostname = host
  return `${url.origin}${path}`
}

/**
 * The address one published page version is served at (§6). The page reads
 * `surface` and `version` back out of its `location.search` to build an action or
 * a comment.
 */
export function pageUrl(
  pagesOrigin: string,
  roomId: string,
  surfaceId: string,
  version: number,
): string {
  const path = `${SURFACE_PAGE_PATH}/${encodeURIComponent(roomId)}/${encodeURIComponent(surfaceId)}/${version}`
  const query = new URLSearchParams({ surface: surfaceId, version: String(version) })
  return `${pageAddress(pagesOrigin, pageHost("page", [roomId, surfaceId]), path)}?${query.toString()}`
}

/** The address one market entry's preview folder is served at (§6, §9), on its own origin. */
export function previewUrl(pagesOrigin: string, entryId: string): string {
  const path = `${PREVIEW_PREFIX}${encodeURIComponent(entryId)}/`
  return pageAddress(pagesOrigin, pageHost("preview", [entryId]), path)
}

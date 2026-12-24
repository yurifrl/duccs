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
 * What one part of an identity looks like in a hostname label: `a-z` and `0-9`
 * survive, and every other byte — the hyphen included — becomes `-` and two
 * lowercase hex digits. Only the letters and digits are unambiguous on their
 * own, so a hyphen always begins an escape or the `--` seam between two parts:
 * an id can never spell either one, and two different identities never read
 * alike.
 */
function escaped(part: string): string {
  let text = ""
  for (const byte of BYTES.encode(part.toLowerCase())) {
    const survives = (byte >= 0x61 && byte <= 0x7a) || (byte >= 0x30 && byte <= 0x39)
    text += survives ? String.fromCharCode(byte) : `-${byte.toString(16).padStart(2, "0")}`
  }
  return text
}

/** SHA-256's first eight working words, the ones a hash starts from (§6). */
const DIGEST_START = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
])

/** SHA-256's sixty-four round constants, in order (§6). */
const DIGEST_ROUNDS = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

/** A working word turned right by `by` bits, kept unsigned so it adds as one. */
function turned(word: number, by: number): number {
  return ((word >>> by) | (word << (32 - by))) >>> 0
}

/**
 * A digest of `label`, for an identity too long to be one (§6): SHA-256, written
 * here because the rule is shared by the core that serves a page and the window
 * that frames it, and neither `node:crypto` nor an awaited `subtle` fits a host
 * that is built while the address is printed. Of its eight words the first five
 * are kept, so a label built on it stays inside its sixty-three characters: 160
 * bits of a collision-resistant hash still names two identities apart, which the
 * escape rules alone cannot do once a label runs out of room.
 */
function digest(label: string): string {
  const message = BYTES.encode(label)
  const padded = new Uint8Array(Math.ceil((message.length + 9) / 64) * 64)
  padded.set(message)
  padded[message.length] = 0x80
  // The length in bits, as a 64-bit big-endian number; a label of 2^32 bits is
  // beyond any string, so the high half of it is nothing.
  const bits = message.length * 8
  const tail = padded.length - 8
  for (let at = 0; at < 4; at += 1) padded[tail + 4 + at] = (bits >>> (24 - at * 8)) & 0xff

  const state = Uint32Array.from(DIGEST_START)
  const words = new Uint32Array(64)
  for (let block = 0; block < padded.length; block += 64) {
    for (let at = 0; at < 16; at += 1) {
      const from = block + at * 4
      words[at] =
        (padded[from] << 24) | (padded[from + 1] << 16) | (padded[from + 2] << 8) | padded[from + 3]
    }
    for (let at = 16; at < 64; at += 1) {
      const older = words[at - 15]
      const newer = words[at - 2]
      const spread = (turned(older, 7) ^ turned(older, 18) ^ (older >>> 3)) >>> 0
      const squeeze = (turned(newer, 17) ^ turned(newer, 19) ^ (newer >>> 10)) >>> 0
      words[at] = (words[at - 16] + spread + words[at - 7] + squeeze) >>> 0
    }

    let a = state[0]
    let b = state[1]
    let c = state[2]
    let d = state[3]
    let e = state[4]
    let f = state[5]
    let g = state[6]
    let h = state[7]
    for (let at = 0; at < 64; at += 1) {
      const sum = (turned(e, 6) ^ turned(e, 11) ^ turned(e, 25)) >>> 0
      const choice = ((e & f) ^ (~e & g)) >>> 0
      const first = (h + sum + choice + DIGEST_ROUNDS[at] + words[at]) >>> 0
      const mix = (turned(a, 2) ^ turned(a, 13) ^ turned(a, 22)) >>> 0
      const most = ((a & b) ^ (a & c) ^ (b & c)) >>> 0
      const second = (mix + most) >>> 0
      h = g
      g = f
      f = e
      e = (d + first) >>> 0
      d = c
      c = b
      b = a
      a = (first + second) >>> 0
    }
    state[0] = (state[0] + a) >>> 0
    state[1] = (state[1] + b) >>> 0
    state[2] = (state[2] + c) >>> 0
    state[3] = (state[3] + d) >>> 0
    state[4] = (state[4] + e) >>> 0
    state[5] = (state[5] + f) >>> 0
    state[6] = (state[6] + g) >>> 0
    state[7] = (state[7] + h) >>> 0
  }
  let hex = ""
  for (let at = 0; at < 5; at += 1) hex += state[at].toString(16).padStart(8, "0")
  return hex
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
  // A headless publisher has no listener. The UI supplies the isolated origin when it opens.
  if (pagesOrigin === "") return path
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

import { describe, expect, test } from "bun:test"

import {
  MAX_PAGE_LABEL,
  PREVIEW_PREFIX,
  pageHost,
  pageUrl,
  previewUrl,
  SURFACE_PAGE_PATH,
} from "../src/pages"

const listener = "http://127.0.0.1:9"

describe("a page's host", () => {
  test("is built from what the page is, and every version of one surface names the same host (§6)", () => {
    const first = new URL(pageUrl(listener, "room_1", "surf_1", 1))
    const second = new URL(pageUrl(listener, "room_1", "surf_1", 2))
    const other = new URL(pageUrl(listener, "room_1", "surf_2", 1))

    expect(first.origin).toBe(second.origin)
    expect(first.origin).not.toBe(other.origin)
  })

  test("carries only what a hostname takes, whatever the ids hold (§6)", () => {
    const host = pageHost("page", ["Room_1", "surf/1 with spaces"])

    expect(host).toMatch(/^[a-z0-9-]+\.localhost$/)
    // The ids are lowered, so a case difference is not a second page.
    expect(pageHost("page", ["room_1", "surf_1"])).toBe(pageHost("page", ["ROOM_1", "SURF_1"]))
    // An escaped byte never reads like a separator, so these three are three pages.
    expect(new Set(["a_b", "a__b", "a-b"].map((id) => pageHost("page", [id]))).size).toBe(3)
  })

  test("is a digest when the identity is too long for one label (§6)", () => {
    const id = "surface_".concat("9".repeat(56))
    const host = pageHost("page", ["room_1", id])

    expect(host.length).toBeLessThanOrEqual(MAX_PAGE_LABEL + ".localhost".length)
    expect(host).toMatch(/^page--[0-9a-f]{40}\.localhost$/)
    expect(host).toBe(pageHost("page", ["room_1", id]))
    expect(host).not.toBe(pageHost("page", ["room_1", `${id}0`]))
  })

  test("gives an id that spells an escape a host of its own (§6)", () => {
    // A part whose hyphen the escape rules could swallow: `a.` and the id a reader could
    // mistake for its escape, and a part holding the separator against two parts.
    expect(pageHost("preview", ["a."])).not.toBe(pageHost("preview", ["a-2e"]))
    expect(pageHost("preview", ["a--b"])).not.toBe(pageHost("preview", ["a", "b"]))
  })

  test("turns every awkward id into a valid label no other id shares (§6)", () => {
    const ids = ["Room_1", "a.b", "-lead", "trail-", "héllo", "ünïcode/œ", "a".repeat(200)]
    const hosts = ids.map((id) => pageHost("preview", [id]))

    for (const host of hosts) {
      const label = host.slice(0, -".localhost".length)
      expect(label).toMatch(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/)
      expect(label.length).toBeLessThanOrEqual(MAX_PAGE_LABEL)
    }
    expect(new Set(hosts).size).toBe(ids.length)
    // Same input, same host: an address survives a restart.
    expect(pageHost("preview", ["-lead"])).toBe(pageHost("preview", ["-lead"]))
  })

  test("takes its digest from the whole escaped label, by SHA-256 (§6)", () => {
    // The first forty hex digits of `printf %s "page--room--sss…" | sha256sum`, with
    // fifty-seven `s`: anyone can check it with a shell and no hash of this project.
    expect(pageHost("page", ["room", "s".repeat(57)])).toBe(
      "page--d158e5e7fe478a9447ddd4171fc74f1d5c3f673f.localhost",
    )
  })

  test("keeps a label that fits all sixty-three characters readable (§6)", () => {
    const label = (host: string) => host.slice(0, -".localhost".length)

    expect(label(pageHost("page", ["s".repeat(57)]))).toBe(`page--${"s".repeat(57)}`)
    expect(label(pageHost("page", ["s".repeat(58)]))).toMatch(/^page--[0-9a-f]{40}$/)
  })
})

describe("a page's address", () => {
  test("is on the page's host, on the pages listener's port and scheme (§6)", () => {
    const address = new URL(pageUrl(listener, "room_1", "surf_1", 3))

    expect(address.protocol).toBe("http:")
    expect(address.port).toBe("9")
    expect(address.hostname).toBe(pageHost("page", ["room_1", "surf_1"]))
    expect(address.pathname).toBe(`${SURFACE_PAGE_PATH}/room_1/surf_1/3`)
    // The page builds an action or a comment from what its own location names.
    expect(address.searchParams.get("surface")).toBe("surf_1")
    expect(address.searchParams.get("version")).toBe("3")
  })

  test("encodes an id rather than letting it name another path (§6)", () => {
    const address = new URL(pageUrl(listener, "room/1", "surf 1", 1))

    expect(address.pathname).toBe(`${SURFACE_PAGE_PATH}/room%2F1/surf%201/1`)
  })

  test("a preview's address is its entry's host, and its folder's path (§6, §9)", () => {
    const address = new URL(previewUrl(listener, "duck-notes"))

    expect(address.hostname).toBe(pageHost("preview", ["duck-notes"]))
    expect(address.pathname).toBe(`${PREVIEW_PREFIX}duck-notes/`)
  })
})

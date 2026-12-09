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
    const id = "surface_".concat("9".repeat(36))
    const host = pageHost("page", ["room_1", id])

    expect(host.length).toBeLessThanOrEqual(MAX_PAGE_LABEL + ".localhost".length)
    expect(host).toBe(pageHost("page", ["room_1", id]))
    expect(host.startsWith("page--")).toBe(true)
    expect(host).not.toBe(pageHost("page", ["room_1", `${id}0`]))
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

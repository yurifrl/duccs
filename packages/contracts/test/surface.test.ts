import { describe, expect, test } from "bun:test"
import { MAX_PAGE_BYTES, MAX_PAGE_FILE_BYTES, MAX_PAGE_FILES } from "../src/limits"
import {
  CANVAS_TAB_PREFIX,
  CanvasCapabilityConfigSchema,
  CanvasCreateArgsSchema,
  CanvasPatchArgsSchema,
  CanvasWriteResultSchema,
  PAGE_ENTRY,
  PAGE_MANIFEST,
  PageManifestSchema,
  SURFACE_BRIDGE_CHANNEL,
  type Surface,
  type SurfaceAction,
  SurfaceActionOutcomeSchema,
  SurfaceActionSchema,
  SurfaceBridgeMessageSchema,
  SurfaceCommentSchema,
  SurfaceFrameSchema,
  SurfaceReadReplySchema,
  SurfaceSchema,
  tabTypeOf,
} from "../src/surface"

describe("Surface", () => {
  test("accepts a versioned tab surface", () => {
    const surface: Surface = {
      id: "s1",
      roomId: "r1",
      ownerDuckId: "duck-1",
      renderer: "json-render",
      placement: "tab",
      title: "Architecture",
      version: 3,
      sourceHash: "abc",
    }
    expect(SurfaceSchema.parse(surface)).toEqual(surface)
  })

  test("rejects an unknown renderer", () => {
    expect(() =>
      SurfaceSchema.parse({
        id: "s1",
        roomId: "r1",
        ownerDuckId: "duck-1",
        renderer: "svg",
        placement: "tab",
        title: "x",
        sourceHash: "a",
      }),
    ).toThrow()
  })
})

describe("bridge messages", () => {
  test("parses an action", () => {
    const action: SurfaceAction = {
      surfaceId: "s1",
      version: 2,
      elementId: "b1",
      name: "advance",
      params: { by: 1 },
    }
    expect(SurfaceActionSchema.parse(action)).toEqual(action)
  })

  test("rejects an empty comment", () => {
    expect(() =>
      SurfaceCommentSchema.parse({ surfaceId: "s1", version: 1, elementId: "b1", text: "" }),
    ).toThrow()
  })
})

describe("SurfaceActionOutcome", () => {
  test("parses each route", () => {
    expect(SurfaceActionOutcomeSchema.parse({ kind: "handled", version: 4 })).toEqual({
      kind: "handled",
      version: 4,
    })
    expect(SurfaceActionOutcomeSchema.parse({ kind: "answer", value: true })).toEqual({
      kind: "answer",
      value: true,
    })
    expect(SurfaceActionOutcomeSchema.parse({ kind: "wake", duckId: "d1", input: "go" })).toEqual({
      kind: "wake",
      duckId: "d1",
      input: "go",
    })
    expect(SurfaceActionOutcomeSchema.parse({ kind: "unhandled" })).toEqual({ kind: "unhandled" })
  })

  test("rejects an unknown route", () => {
    expect(() => SurfaceActionOutcomeSchema.parse({ kind: "ignore" })).toThrow()
  })
})

describe("surface drafts", () => {
  test("a draft travels beside the version, and promoting it is a new version (§6 step 2)", () => {
    const surface: Surface = {
      id: "s1",
      roomId: "r1",
      ownerDuckId: "duck-1",
      renderer: "json-render",
      placement: "tab",
      title: "Architecture",
      version: 3,
      sourceHash: "abc",
      draft: { sourceHash: "abc2", at: 10 },
    }
    expect(SurfaceSchema.parse(surface).draft?.sourceHash).toBe("abc2")
    expect(() => SurfaceSchema.parse({ ...surface, draft: { sourceHash: "abc2" } })).toThrow()
  })
})

describe("bridge, frames and canvases", () => {
  test("a bridge message carries the channel and the nonce its mount minted (§6)", () => {
    const message = SurfaceBridgeMessageSchema.parse({
      channel: SURFACE_BRIDGE_CHANNEL,
      kind: "comment",
      nonce: "nonce-1",
      comment: { surfaceId: "s1", version: 1, elementId: "b1", text: "tighten this" },
    })
    expect(message.kind).toBe("comment")
    expect(() =>
      SurfaceBridgeMessageSchema.parse({
        channel: "duck-other",
        kind: "comment",
        nonce: "nonce-1",
        comment: { surfaceId: "s1", version: 1, elementId: "b1", text: "x" },
      }),
    ).toThrow()
  })

  test("a frame is a published page with a nonce, or an outside site without one (§6)", () => {
    const page = SurfaceFrameSchema.parse({ kind: "page", url: "/page/r1/s1/2", nonce: "nonce-1" })
    expect(page.kind).toBe("page")
    expect(SurfaceFrameSchema.parse({ kind: "site", url: "https://example.com" }).kind).toBe("site")
    expect(() => SurfaceFrameSchema.parse({ kind: "page", url: "/page/r1/s1/2" })).toThrow()
    expect(() =>
      SurfaceFrameSchema.parse({ kind: "site", url: "https://example.com", nonce: "n" }),
    ).toThrow()
  })

  test("a surface's tab type comes from its renderer, never parsed back out of it (§6)", () => {
    expect(tabTypeOf("html")).toBe("html")
    expect(tabTypeOf("openui")).toBe(`${CANVAS_TAB_PREFIX}openui`)
    expect(tabTypeOf("markdown")).toBe("markdown")
  })

  test("a canvas capability's config names the renderer its canvases draw with (§3, §6)", () => {
    expect(CanvasCapabilityConfigSchema.parse({ renderer: "openui" }).renderer).toBe("openui")
    expect(() => CanvasCapabilityConfigSchema.parse({ renderer: "svg" })).toThrow()
  })

  test("a page manifest lists the origins its scripts reach and the origins it frames (§6)", () => {
    expect(PageManifestSchema.parse({})).toEqual({})
    const manifest = PageManifestSchema.parse({
      connectSrc: ["https://api.example.com"],
      frameSrc: ["https://example.com"],
    })
    expect(manifest.connectSrc).toEqual(["https://api.example.com"])
    expect(manifest.frameSrc).toEqual(["https://example.com"])
    expect(() => PageManifestSchema.parse({ frameSrc: [""] })).toThrow()
  })

  /*
   * A manifest's source is an origin and nothing after it: the policy takes origins,
   * so a value the browser would not read as one would quietly empty the directive
   * (§6). `https://example.com:443` is refused with the rest: it is not its own
   * origin, which is `https://example.com`.
   */
  test("a manifest's source is a scheme, a host and a port, and nothing after them (§6)", () => {
    for (const origin of [
      "https://example.com",
      "http://example.com",
      "https://api.example.com:8443",
      "http://127.0.0.1:3000",
    ]) {
      expect(PageManifestSchema.parse({ connectSrc: [origin] }).connectSrc).toEqual([origin])
    }

    for (const source of [
      "https://*.example.com",
      "https://foo..bar",
      "https://example.com:999999999999",
      "https://example.com:0",
      "https://example.com:443",
      "https://example.com/",
      "https://api.example.com/v1",
      "https://example.com?q=1",
      "https://example.com#top",
      "https://user:pw@example.com",
      "ftp://example.com",
      "api.example.com",
      "*",
    ]) {
      expect(() => PageManifestSchema.parse({ frameSrc: [source] })).toThrow()
    }
  })
})

describe("canvas tools", () => {
  test("a create carries the source the renderer stores, and its result names the elements it wrote (§5, §6)", () => {
    const args = CanvasCreateArgsSchema.parse({ title: "Latency", source: { root: "a" } })
    expect(args.source).toEqual({ root: "a" })

    const wrote = CanvasWriteResultSchema.parse({
      ok: true,
      surfaceId: "s1",
      version: 1,
      elementIds: ["a", "b"],
    })
    expect(wrote.ok && wrote.elementIds).toEqual(["a", "b"])
  })

  test("a write answers why it could not apply rather than throwing (§5, §6)", () => {
    const refused = CanvasWriteResultSchema.parse({
      ok: false,
      errors: ["the patch names an element the source does not declare"],
    })
    expect(!refused.ok && refused.errors).toHaveLength(1)
  })

  test("a patch carries the renderer's own edit form (§5, §6)", () => {
    const args = CanvasPatchArgsSchema.parse({
      surfaceId: "s1",
      patch: [{ op: "add", path: "/elements/b", value: {} }],
    })
    expect(args.surfaceId).toBe("s1")
  })
})

describe("surface.read", () => {
  test("one version, the source its hash resolves to and every element id (§6, §11)", () => {
    const reply = SurfaceReadReplySchema.parse({
      surface: {
        id: "s1",
        roomId: "r1",
        ownerDuckId: "duck-1",
        renderer: "openui",
        placement: "tab",
        title: "Latency",
        version: 2,
        sourceHash: "abc",
      },
      source: { root: "a" },
      elementIds: ["a"],
    })
    expect(reply.source).toEqual({ root: "a" })
    expect(reply.elementIds).toEqual(["a"])
  })
})

describe("site surfaces", () => {
  test("a site surface stores no bytes: it is a frame and a title (§6)", () => {
    const surface = SurfaceSchema.parse({
      id: "s2",
      roomId: "r1",
      ownerDuckId: "duck-1",
      renderer: "html",
      placement: "tab",
      title: "docs.example.com",
      version: 2,
      sourceHash: "empty",
      frame: { url: "https://docs.example.com", allow: "https://docs.example.com" },
    })
    expect(surface.frame?.url).toBe("https://docs.example.com")
    expect(() => SurfaceSchema.parse({ ...surface, frame: { url: "https://x.dev" } })).toThrow()
  })

  test("surface.read carries the frame with the version, so a client needs no second read (§6, §11)", () => {
    const reply = SurfaceReadReplySchema.parse({
      surface: {
        id: "s2",
        roomId: "r1",
        ownerDuckId: "duck-1",
        renderer: "html",
        placement: "tab",
        title: "docs.example.com",
        version: 2,
        sourceHash: "empty",
        frame: { url: "https://docs.example.com", allow: "https://docs.example.com" },
      },
      source: null,
      elementIds: [],
    })
    expect(reply.surface.frame).toEqual({
      url: "https://docs.example.com",
      allow: "https://docs.example.com",
    })
  })
})
describe("published pages", () => {
  test("the entry file, the manifest and the three limits are named once (§6)", () => {
    expect(PAGE_ENTRY).toBe("index.html")
    expect(PAGE_MANIFEST).toBe("page.json")
    expect(MAX_PAGE_FILE_BYTES).toBeLessThanOrEqual(MAX_PAGE_BYTES)
    expect(MAX_PAGE_FILES).toBeGreaterThan(0)
  })
})

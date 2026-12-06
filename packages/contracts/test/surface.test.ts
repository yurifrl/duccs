import { describe, expect, test } from "bun:test"

import {
  CANVAS_TAB_PREFIX,
  CanvasCapabilityConfigSchema,
  canvasTabType,
  PageManifestSchema,
  SURFACE_BRIDGE_CHANNEL,
  type Surface,
  type SurfaceAction,
  SurfaceActionOutcomeSchema,
  SurfaceActionSchema,
  SurfaceBridgeMessageSchema,
  SurfaceCommentSchema,
  SurfaceFrameSchema,
  SurfaceSchema,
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
      contentHash: "abc",
      bodyHash: "def",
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
        version: 0,
        contentHash: "a",
        bodyHash: "b",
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
      contentHash: "abc",
      bodyHash: "def",
      draft: { contentHash: "abc2", bodyHash: "def2", at: 10 },
    }
    expect(SurfaceSchema.parse(surface).draft?.contentHash).toBe("abc2")
    expect(() =>
      SurfaceSchema.parse({ ...surface, draft: { contentHash: "abc2", bodyHash: "def2" } }),
    ).toThrow()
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

  test("a canvas's tab type is spelled once, from its renderer (§6)", () => {
    expect(canvasTabType("html")).toBe(`${CANVAS_TAB_PREFIX}html`)
    expect(canvasTabType("openui")).toBe("canvas.openui")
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
})

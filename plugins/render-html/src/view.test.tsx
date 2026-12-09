import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import {
  pageHost,
  PluginManifestSchema,
  SURFACE_BRIDGE_CHANNEL,
  SurfaceSchema,
} from "@duck/contracts"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import {
  acceptFrameMessage,
  frameAddress,
  frameOf,
  HtmlFrame,
  INLINE_HEIGHT_PX,
  InlineHtmlSurface,
  pageFrame,
} from "./view"

const root = join(import.meta.dir, "..")

/** The origin published pages live on: its own loopback port, never the app's (§6, §11). */
const PAGES = "http://127.0.0.1:9"

describe("the render-html manifest", () => {
  test("validates and names the built view module", async () => {
    const manifest = PluginManifestSchema.parse(await Bun.file(join(root, "plugin.json")).json())
    expect(manifest.id).toBe("render-html")
    expect(manifest.view).toBe("dist/view.js")
  })
})

describe("the frame a page is drawn in", () => {
  test("sandboxes a page on its own origin, so it never shares the app's", () => {
    const frame = pageFrame(PAGES, "room-1", "surf-1", 2)
    const html = renderToStaticMarkup(
      createElement(HtmlFrame, { frame, title: "walk", version: 2 }),
    )
    expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-forms"')
    // The page's origin is its own, on the listener's port: never the app's (§6).
    const { origin } = new URL(frame.url)
    expect(origin).not.toBe(PAGES)
    expect(html).toContain(`${origin}/page/room-1/surf-1/2`)
    expect(html).not.toContain('src="http://app.test')
    expect(html).toContain("v2")
  })

  test("hands the page its nonce in the address the frame is loaded at", () => {
    const frame = pageFrame(PAGES, "room-1", "surf-1", 2)
    if (frame.kind !== "page") throw new Error("a published page is a page frame")
    // The surface the core ships carries no nonce: only the mount that frames it knows one.
    expect(new URL(frame.url).searchParams.get("nonce")).toBeNull()

    const address = new URL(frameAddress(frame))
    expect(address.hostname).toBe(pageHost("page", ["room-1", "surf-1"]))
    expect(address.pathname).toBe("/page/room-1/surf-1/2")
    expect(address.searchParams.get("nonce")).toBe(frame.nonce)
  })

  test("points an outside-site frame at the site's own address", () => {
    const html = renderToStaticMarkup(
      createElement(HtmlFrame, {
        frame: { kind: "site", url: "https://example.test/guide" },
        title: "guide",
        version: 1,
      }),
    )
    expect(html).toContain('src="https://example.test/guide"')
    expect(html).not.toContain("/page/")
  })

  test("draws a page inline at a fixed height", () => {
    const html = renderToStaticMarkup(
      createElement(InlineHtmlSurface, {
        frame: { kind: "site", url: "https://example.test" },
        title: "site",
        version: 1,
      }),
    )
    expect(html).toContain(`height:${INLINE_HEIGHT_PX}px`)
  })
})

describe("the frame a surface asks for", () => {
  const surface = (frame?: { url: string; allow: string }) =>
    SurfaceSchema.parse({
      id: "surf-1",
      roomId: "room-1",
      ownerDuckId: "dana",
      renderer: "html",
      placement: "tab",
      title: "guide",
      version: 3,
      sourceHash: "abc",
      ...(frame === undefined ? {} : { frame }),
    })

  test("frames a published page at the version it shows", () => {
    const frame = frameOf(surface(), PAGES)
    expect(frame?.kind).toBe("page")
    if (frame === undefined) throw new Error("a page surface is a page frame")
    expect(new URL(frame.url).hostname).toBe(pageHost("page", ["room-1", "surf-1"]))
    expect(frame.url).toContain("/page/room-1/surf-1/3")
  })

  test("frames a site surface at its own address, under the origin it allows", () => {
    const frame = frameOf(
      surface({ url: "https://walk.example/docs/run", allow: "https://walk.example" }),
      PAGES,
    )
    expect(frame).toEqual({ kind: "site", url: "https://walk.example/docs/run" })
  })

  test("refuses a site whose allowed origin is not its own, or that is not http", () => {
    expect(
      frameOf(
        surface({ url: "https://walk.example/run", allow: "https://evil.example" }),
        PAGES,
      ),
    ).toBeUndefined()
    expect(frameOf(surface({ url: "javascript:alert(1)", allow: "null" }), PAGES)).toBeUndefined()
  })
})

describe("the bridge", () => {
  const nonce = "mount-nonce"
  const frameWindow = { name: "the frame" }
  const comment = {
    channel: SURFACE_BRIDGE_CHANNEL,
    kind: "comment" as const,
    nonce,
    comment: { surfaceId: "surf-1", version: 2, elementId: "hero", text: "why this step?" },
  }

  test("forwards a message from the frame's own window", () => {
    const message = acceptFrameMessage(
      { source: frameWindow, data: comment, origin: PAGES },
      frameWindow,
      nonce,
      PAGES,
    )
    expect(message?.kind).toBe("comment")
  })

  test("ignores a message from another window", () => {
    const other = { name: "another frame" }
    expect(
      acceptFrameMessage(
        { source: other, data: comment, origin: PAGES },
        frameWindow,
        nonce,
        PAGES,
      ),
    ).toBeUndefined()
  })

  test("ignores the frame's own window posting from another origin", () => {
    expect(
      acceptFrameMessage(
        { source: frameWindow, data: comment, origin: "https://evil.example" },
        frameWindow,
        nonce,
        PAGES,
      ),
    ).toBeUndefined()
  })

  test("ignores a message that carries no nonce of this mount", () => {
    expect(
      acceptFrameMessage(
        { source: frameWindow, data: { ...comment, nonce: "guessed" }, origin: PAGES },
        frameWindow,
        nonce,
        PAGES,
      ),
    ).toBeUndefined()
    expect(
      acceptFrameMessage(
        { source: frameWindow, data: { text: "hi" }, origin: PAGES },
        frameWindow,
        nonce,
        PAGES,
      ),
    ).toBeUndefined()
  })
})

describe("the built view module", () => {
  test("builds, and the path the manifest names exports a component", async () => {
    const build = Bun.spawnSync(["bun", "run", "build"], { cwd: root })
    expect(build.exitCode).toBe(0)

    const manifest = (await Bun.file(join(root, "plugin.json")).json()) as { view?: string }
    if (manifest.view === undefined) throw new Error("plugin.json names no view")
    const module = (await import(join(root, manifest.view))) as { default?: unknown }
    expect(typeof module.default).toBe("function")
  })
})

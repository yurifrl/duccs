import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { PluginManifestSchema, SURFACE_BRIDGE_CHANNEL, SurfaceSchema } from "@duck/contracts"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import {
  acceptFrameMessage,
  frameOf,
  HtmlFrame,
  INLINE_HEIGHT_PX,
  InlineHtmlSurface,
  pageFrame,
} from "./view"

const root = join(import.meta.dir, "..")

describe("the render-html manifest", () => {
  test("validates and names the built view module", async () => {
    const manifest = PluginManifestSchema.parse(await Bun.file(join(root, "plugin.json")).json())
    expect(manifest.id).toBe("render-html")
    expect(manifest.view).toBe("dist/view.js")
  })
})

describe("the frame a page is drawn in", () => {
  test("sandboxes scripts without granting our origin", () => {
    const frame = pageFrame("room-1", "surf-1", 2)
    const html = renderToStaticMarkup(
      createElement(HtmlFrame, { frame, title: "walk", version: 2 }),
    )
    expect(html).toContain('sandbox="allow-scripts"')
    expect(html).not.toContain("allow-same-origin")
    expect(html).toContain("/page/room-1/surf-1/2")
    expect(html).toContain("v2")
  })

  test("hands the page its nonce in the address it is served at", () => {
    const frame = pageFrame("room-1", "surf-1", 2)
    if (frame.kind !== "page") throw new Error("a published page is a page frame")
    const address = new URL(frame.url, "http://app.test")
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
    const frame = frameOf(surface())
    expect(frame?.kind).toBe("page")
    expect(frame?.url).toContain("/page/room-1/surf-1/3")
  })

  test("frames a site surface at its own address, under the origin it allows", () => {
    const frame = frameOf(
      surface({ url: "https://walk.example/docs/run", allow: "https://walk.example" }),
    )
    expect(frame).toEqual({ kind: "site", url: "https://walk.example/docs/run" })
  })

  test("refuses a site whose allowed origin is not its own, or that is not http", () => {
    expect(
      frameOf(surface({ url: "https://walk.example/run", allow: "https://evil.example" })),
    ).toBeUndefined()
    expect(frameOf(surface({ url: "javascript:alert(1)", allow: "null" }))).toBeUndefined()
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
    const message = acceptFrameMessage({ source: frameWindow, data: comment }, frameWindow, nonce)
    expect(message?.kind).toBe("comment")
  })

  test("ignores a message from another window", () => {
    const other = { name: "another frame" }
    expect(acceptFrameMessage({ source: other, data: comment }, frameWindow, nonce)).toBeUndefined()
  })

  test("ignores a message that carries no nonce of this mount", () => {
    expect(
      acceptFrameMessage(
        { source: frameWindow, data: { ...comment, nonce: "guessed" } },
        frameWindow,
        nonce,
      ),
    ).toBeUndefined()
    expect(acceptFrameMessage({ source: frameWindow, data: { text: "hi" } }, frameWindow, nonce))
      .toBeUndefined()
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

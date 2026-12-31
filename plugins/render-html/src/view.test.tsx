import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import {
  duckFromDefinition,
  DuckDefinitionSchema,
  type EventName,
  type EventPayloads,
  pageHost,
  PluginManifestSchema,
  type PluginView,
  SURFACE_BRIDGE_CHANNEL,
  SURFACE_FRAME_SANDBOX,
  SurfaceSchema,
} from "@duck/contracts"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import HtmlTabView, {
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
      createElement(HtmlFrame, { frame, surfaceId: "surf-1", title: "walk", version: 2 }),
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
        surfaceId: "surf-1",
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
        surfaceId: "surf-1",
        title: "site",
        version: 1,
      }),
    )
    expect(html).toContain(`height:${INLINE_HEIGHT_PX}px`)
  })
})

/** A reply nobody reads: the tab only posts, and a test has no core to answer it. */
const NO_REPLY = undefined as never

/** The duck whose page this tab shows, as a definition file would write it (§3, §9). */
const SCOUT = duckFromDefinition(
  DuckDefinitionSchema.parse({ name: "Scout", instructions: "Read the room." }),
  "scout",
  "installed",
)

/** The duck's own tab, before any page has reached its surface. */
function tabView(overrides: Partial<PluginView> = {}): PluginView {
  return {
    pluginId: "render-html",
    room: { id: "room-1", name: "DUCCS", duckIds: ["scout"], fanOutPerSave: 1 },
    tab: {
      id: "tab_surf-1",
      roomId: "room-1",
      duckId: "scout",
      type: "html",
      renderer: "html",
      title: "guide",
    },
    ducks: [SCOUT],
    pagesOrigin: PAGES,
    send: async () => NO_REPLY,
    subscribe: <K extends EventName>(_event: K, _handler: (payload: EventPayloads[K]) => void) =>
      () => undefined,
    ...overrides,
  }
}

describe("the duck's own tab", () => {
  test("names the duck from the roster while it has published no page", () => {
    const html = renderToStaticMarkup(createElement(HtmlTabView, tabView()))
    expect(html).toContain("Scout has not published a page yet.")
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

  test("the mounted plugin sizes an inline page and frames its precise version", () => {
    const pinned = { ...surface(), version: 1 }
    const view = tabView({
      surfaceId: pinned.id,
      inline: { surface: pinned, source: "", elementIds: [] },
    })
    const html = renderToStaticMarkup(createElement(HtmlTabView, view))
    expect(html).toContain("/page/room-1/surf-1/1")
    expect(html).toContain(`height:${INLINE_HEIGHT_PX}px`)
    expect(html).toContain(`sandbox="${SURFACE_FRAME_SANDBOX}"`)
  })

  test("frames a published page at the version it shows", () => {
    const frame = frameOf(surface(), PAGES)
    expect(frame?.kind).toBe("page")
    if (frame === undefined) throw new Error("a page surface is a page frame")
    expect(new URL(frame.url).hostname).toBe(pageHost("page", ["room-1", "surf-1"]))
    expect(frame.url).toContain("/page/room-1/surf-1/3")
  })

  /*
   * A launch URL that names no pages origin leaves a page unframed rather than
   * framing it on the app's own origin, where the app's storage and its socket
   * live (§6, §11).
   */
  test("frames no page at all when the launch names no pages origin", () => {
    expect(frameOf(surface(), undefined)).toBeUndefined()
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
  const shown = { nonce, origin: PAGES, surfaceId: "surf-1", version: 2 }
  const frameWindow = { name: "the frame" }
  const comment = {
    channel: SURFACE_BRIDGE_CHANNEL,
    kind: "comment" as const,
    nonce,
    comment: { surfaceId: "surf-1", version: 2, elementId: "hero", text: "why this step?" },
  }
  const action = {
    channel: SURFACE_BRIDGE_CHANNEL,
    kind: "action" as const,
    nonce,
    action: { surfaceId: "surf-1", version: 2, elementId: "go", name: "press", params: {} },
  }

  test("forwards a message from the frame's own window, naming the surface it draws", () => {
    const message = acceptFrameMessage(
      { source: frameWindow, data: comment, origin: PAGES },
      frameWindow,
      shown,
    )
    expect(message?.kind).toBe("comment")
    const pressed = acceptFrameMessage(
      { source: frameWindow, data: action, origin: PAGES },
      frameWindow,
      shown,
    )
    expect(pressed?.kind).toBe("action")
  })

  test("ignores a message from another window", () => {
    const other = { name: "another frame" }
    expect(
      acceptFrameMessage({ source: other, data: comment, origin: PAGES }, frameWindow, shown),
    ).toBeUndefined()
  })

  test("ignores the frame's own window posting from another origin", () => {
    expect(
      acceptFrameMessage(
        { source: frameWindow, data: comment, origin: "https://evil.example" },
        frameWindow,
        shown,
      ),
    ).toBeUndefined()
  })

  test("ignores a message that carries no nonce of this mount", () => {
    expect(
      acceptFrameMessage(
        { source: frameWindow, data: { ...comment, nonce: "guessed" }, origin: PAGES },
        frameWindow,
        shown,
      ),
    ).toBeUndefined()
    expect(
      acceptFrameMessage(
        { source: frameWindow, data: { text: "hi" }, origin: PAGES },
        frameWindow,
        shown,
      ),
    ).toBeUndefined()
  })

  /*
   * The page writes its own address's `surface` and `version` into what it posts, so without this
   * check one page could act on another surface's tab, or on a version the person is not looking
   * at (§6). A preview is content nobody installed: it names no surface, so nothing it posts passes.
   */
  test("ignores a message naming another surface, or another version", () => {
    expect(
      acceptFrameMessage(
        {
          source: frameWindow,
          data: { ...comment, comment: { ...comment.comment, surfaceId: "surf-2" } },
          origin: PAGES,
        },
        frameWindow,
        shown,
      ),
    ).toBeUndefined()
    expect(
      acceptFrameMessage(
        {
          source: frameWindow,
          data: { ...action, action: { ...action.action, version: 1 } },
          origin: PAGES,
        },
        frameWindow,
        shown,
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

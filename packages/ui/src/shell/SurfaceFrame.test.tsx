import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { SURFACE_FRAME_SANDBOX, type Surface } from "@duck/contracts"
import { act, createElement } from "react"

import { UiProvider } from "../provider"
import { SurfaceFrame } from "./SurfaceFrame"

/**
 * A site surface: a frame and a title, and no files of its own (§6). The frame
 * points at the test's own origin, the one the framer can load in a document.
 */
function site(): Surface {
  const origin = window.location.origin
  return {
    id: "surf_1",
    roomId: "room_1",
    ownerDuckId: "duck_1",
    renderer: "html",
    placement: "tab",
    title: "the site",
    version: 3,
    sourceHash: "sha-256:abc",
    frame: { url: `${origin}/surf`, allow: origin },
  }
}

let unregister: () => Promise<void>

describe("the frame around a surface", () => {
  beforeAll(async () => {
    // Loaded here, and registered before `react-dom/client`, which reads the document once.
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
    // A site's frame is only a frame when it has a window of its own, and happy-dom does not
    // give an iframe one unless page loading is turned on.
    await GlobalRegistrator.register({ settings: { enableIframePageLoading: true } })
    unregister = () => GlobalRegistrator.unregister()
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterAll(async () => {
    await unregister()
  })

  /** Renders one framed surface and hands back the document it drew. */
  async function mount() {
    const { createRoot } = await import("react-dom/client")
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    const surface = site()
    await act(async () => {
      root.render(
        createElement(
          UiProvider,
          null,
          createElement(SurfaceFrame, {
            surface,
            versions: [surface],
            onPickVersion: () => {},
          }),
        ),
      )
    })

    return { container, surface, root }
  }

  test("draws the site's own address under the sandbox every frame shares (§6)", async () => {
    const { container, surface, root } = await mount()

    const frame = container.querySelector("iframe")
    if (frame === null) throw new Error("the surface drew no frame")
    const drawn = surface.frame
    if (drawn === undefined) throw new Error("a site surface names its frame")
    expect(frame.getAttribute("src")).toBe(drawn.url)
    expect(frame.getAttribute("sandbox")).toBe(SURFACE_FRAME_SANDBOX)

    act(() => root.unmount())
  })

  /*
   * One bridge, in the renderer that owns it: a page's words reach the client through the plugin
   * view that drew the page, checked for source, origin, nonce and the surface it names. This
   * frame wraps a site and hears nothing (§6).
   */
  test("listens for no message at all", async () => {
    const added: string[] = []
    const listen = window.addEventListener.bind(window)
    window.addEventListener = ((type: string, ...rest: unknown[]) => {
      added.push(type)
      return listen(type, ...(rest as [EventListener]))
    }) as typeof window.addEventListener

    const { root } = await mount()
    window.addEventListener = listen

    expect(added).not.toContain("message")

    act(() => root.unmount())
  })
})

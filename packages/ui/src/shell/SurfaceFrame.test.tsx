import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { Surface } from "@duck/contracts"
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

describe("the bridge around a framed page", () => {
  beforeAll(async () => {
    // Loaded here, and registered before `react-dom/client`, which reads the document once.
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
    // The bridge only exists when the frame has a window of its own, and happy-dom does not
    // give an iframe one unless page loading is turned on.
    await GlobalRegistrator.register({ settings: { enableIframePageLoading: true } })
    unregister = () => GlobalRegistrator.unregister()
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterAll(async () => {
    await unregister()
  })

  /** Renders one framed surface and hands back the frame and what reached the caller. */
  async function mount() {
    const { createRoot } = await import("react-dom/client")
    const actions: { elementId: string; name: string; params: Record<string, unknown> }[] = []
    const comments: { elementId: string; text: string }[] = []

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
            elementIds: ["el-1", "el-2"],
            versions: [surface],
            comments: [],
            onPickVersion: () => {},
            onComment: (comment) => comments.push(comment),
            onAction: (action) => actions.push(action),
          }),
        ),
      )
    })

    const frame = container.querySelector("iframe")
    if (frame === null) throw new Error("the surface drew no frame")
    if (frame.contentWindow === null) throw new Error("the frame has no window")

    return { actions, comments, frame, frameWindow: frame.contentWindow, root }
  }

  /** One message as a page posts it (§6): channel, kind, and a payload naming an element. */
  function message(source: Window, data: unknown): void {
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data, source }))
    })
  }

  test("a message from the framed page reaches the effect it names", async () => {
    const { actions, frameWindow, root } = await mount()

    message(frameWindow, {
      channel: "duck-surface",
      kind: "action",
      payload: { elementId: "el-1", name: "press", params: { count: 2 } },
    })

    expect(actions).toEqual([{ elementId: "el-1", name: "press", params: { count: 2 } }])

    act(() => root.unmount())
  })

  test("nothing else acts: another window, another channel, another element", async () => {
    const { actions, frameWindow, root } = await mount()

    const payload = { elementId: "el-1", name: "press", params: {} }
    message(window, { channel: "duck-surface", kind: "action", payload })
    message(frameWindow, { channel: "somebody-else", kind: "action", payload })
    message(frameWindow, {
      channel: "duck-surface",
      kind: "action",
      payload: { elementId: "el-9", name: "press", params: {} },
    })

    expect(actions).toEqual([])

    act(() => root.unmount())
  })
})

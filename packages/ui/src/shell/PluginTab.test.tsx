import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { act, createElement, type ReactNode } from "react"

import { UiProvider } from "../provider"
import { VIEW_CAUGHT_LOG, ViewBoundary } from "./PluginTab"

/** A view module that throws the way a broken plugin's does. */
function brokenView(): ReactNode {
  throw new Error("the plugin's view threw")
}

let unregister: () => Promise<void>

describe("the boundary around a plugin's view", () => {
  beforeAll(async () => {
    // Loaded here, and registered before `react-dom/client`, which reads the document once.
    const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
    await GlobalRegistrator.register()
    unregister = () => GlobalRegistrator.unregister()
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
  })

  afterAll(async () => {
    await unregister()
  })

  test("a view that throws leaves a note on screen, and the error reaches the log", async () => {
    // Loaded here rather than at the top of the file: `react-dom/client` reads the document
    // once, when it loads, and there is no document until the registration above.
    const { createRoot } = await import("react-dom/client")
    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)
    const logged = spyOn(console, "error")
    try {
      await act(async () => {
        root.render(
          <UiProvider>
            <ViewBoundary>{createElement(brokenView)}</ViewBoundary>
          </UiProvider>,
        )
      })

      // The window keeps drawing: the note stands where the view would have been.
      expect(container.textContent).toContain("the plugin's view threw")

      // The note says that the view failed; the log is the one place the error itself is
      // kept, and it is what finds the plugin that threw (§F18).
      const ours = logged.mock.calls.find((call) => call[0] === VIEW_CAUGHT_LOG)
      expect(ours).toBeDefined()
      expect((ours?.[1] as Error).message).toBe("the plugin's view threw")
    } finally {
      logged.mockRestore()
      await act(async () => root.unmount())
      container.remove()
    }
  })
})

import { afterAll, beforeAll, expect, test } from "bun:test"
import { act } from "react"

let unregister: () => Promise<void>
beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(async () => unregister())

const update = {
  version: "0.3.0-nightly.202612311530",
  current: "0.3.0-nightly.202612301200",
  notes: "Build of main at a1b2c3d.\n\n**Fixes**\n- a1b2c3d web: keep the draft on reload\n",
}

async function mount(props: Record<string, unknown>) {
  const { createRoot } = await import("react-dom/client")
  const { UiProvider, UpdateControl } = await import("../index")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const installs: number[] = []
  const render = (next: Record<string, unknown>) => act(async () => {
    root.render(<UiProvider>
      <UpdateControl update={update} onInstall={() => installs.push(installs.length)} {...next} />
    </UiProvider>)
  })
  await render(props)
  const button = () => container.querySelector<HTMLElement>('[aria-label^="update available: DUCCS"]')!
  const card = () => container.querySelector<HTMLElement>('[role="dialog"]')
  const action = (label: string) => container.querySelector<HTMLElement>(`[role="dialog"] [aria-label="${label}"]`)
  return { container, render, installs, button, card, action, unmount: () => act(async () => root.unmount()) }
}

test("the control waits to be pressed, then shows the build, what changed and one way to install it", async () => {
  const view = await mount({})
  expect(view.button().getAttribute("aria-label")).toBe("update available: DUCCS 0.3.0-nightly.202612311530")
  expect(view.card()).toBeNull()

  await act(async () => view.button().click())
  const text = view.card()!.textContent
  expect(text).toContain("Update available")
  expect(text).toContain("DUCCS 0.3.0-nightly.202612311530 · you have 0.3.0-nightly.202612301200")
  expect(text).toContain("web: keep the draft on reload")
  // The notes are drawn, not shown as their source.
  expect(text).not.toContain("**")

  await act(async () => view.action("Update and restart")!.click())
  expect(view.installs).toEqual([0])
  await view.unmount()
})

test("while it installs the button says how far it is and cannot be pressed again", async () => {
  const view = await mount({ installing: {} })
  await act(async () => view.button().click())
  expect(view.action("Updating…")!.getAttribute("aria-disabled")).toBe("true")

  await view.render({ installing: { percent: 42 } })
  await act(async () => view.action("Downloading 42%")!.click())
  expect(view.installs).toEqual([])
  await view.unmount()
})

test("a failed install says why, aloud and on the closed control, and offers another try", async () => {
  const view = await mount({ installing: {} })
  expect(view.button().getAttribute("aria-label")).not.toContain("failed")

  await view.render({ failure: "The download stopped." })
  expect(view.card()).toBeNull()
  expect(view.button().getAttribute("aria-label")).toBe(
    "update available: DUCCS 0.3.0-nightly.202612311530, install failed",
  )

  await act(async () => view.button().click())
  expect(view.card()!.querySelector('[role="alert"]')!.textContent).toBe("The download stopped.")
  await act(async () => view.action("Try again")!.click())
  expect(view.installs).toEqual([0])
  await view.unmount()
})

test("a copy something else updates says so and offers no button", async () => {
  const view = await mount({ update: { ...update, blocked: "This copy was installed by Nix, which also updates it." } })
  await act(async () => view.button().click())
  expect(view.card()!.textContent).toContain("installed by Nix")
  expect(view.action("Update and restart")).toBeNull()
  await view.unmount()
})

test("Escape puts the card away and leaves the control in the rail", async () => {
  const view = await mount({})
  await act(async () => view.button().click())
  expect(view.card()).not.toBeNull()
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })))
  expect(view.card()).toBeNull()
  expect(view.button()).not.toBeNull()
  await view.unmount()
})

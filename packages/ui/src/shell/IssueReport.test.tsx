import { afterAll, beforeAll, expect, test } from "bun:test"
import { act } from "react"
import { ISSUE_TITLE_LIMIT, newIssueUrl } from "@duck/contracts/issue"

let unregister: () => Promise<void>

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})
afterAll(async () => unregister())

async function mount() {
  const { createRoot } = await import("react-dom/client")
  const { UiProvider, IssueReport } = await import("../index")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const opened: string[] = []
  let closes = 0
  await act(async () =>
    root.render(
      <UiProvider>
        <IssueReport onClose={() => closes++} openPage={(url) => opened.push(url)} />
      </UiProvider>,
    ),
  )
  const button = (label: string) => container.querySelector<HTMLElement>(`[aria-label="${label}"]`)!
  const title = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="issue title"]')!
  const write = (field: HTMLTextAreaElement, text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text)
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
  return {
    container,
    opened,
    closes: () => closes,
    button,
    title,
    write,
    press: (label: string) => act(async () => button(label).click()),
    unmount: () =>
      act(async () => {
        root.unmount()
        container.remove()
      }),
  }
}

const paste = (...files: File[]) =>
  act(async () => {
    const event = new Event("paste")
    Reflect.set(event, "clipboardData", { files })
    window.dispatchEvent(event)
  })

const picture = () => new File(["x"], "screen.png", { type: "image/png" })

test("the form does not submit without a title", async () => {
  const view = await mount()
  await view.write(view.title(), "   ")
  expect(view.button("open issue page").getAttribute("aria-disabled")).toBe("true")
  await view.press("open issue page")
  expect(view.opened).toEqual([])
  expect(view.title().maxLength).toBe(ISSUE_TITLE_LIMIT)
  await view.unmount()
})

test("a report with no photos opens the issue page and closes", async () => {
  const view = await mount()
  await view.press("Feature")
  await view.write(view.title(), "Dark rail")
  await view.write(view.container.querySelector('textarea[aria-label="issue description"]')!, "**please**")
  await view.press("open issue page")
  expect(view.opened).toEqual([newIssueUrl({ kind: "feature", title: "Dark rail", body: "**please**" }).url])
  expect(view.closes()).toBe(1)
  await view.unmount()
})

test("a pasted photo keeps the dialog open to be copied into the page, and its address is released", async () => {
  const revoked: string[] = []
  const revoke = URL.revokeObjectURL
  URL.revokeObjectURL = (url) => void revoked.push(url)
  const view = await mount()
  await paste(picture(), new File(["x"], "notes.txt", { type: "text/plain" }))
  expect(view.container.querySelectorAll("img")).toHaveLength(1)
  await view.write(view.title(), "Blank screen")
  await view.press("open issue page")
  expect(view.opened).toHaveLength(1)
  expect(view.closes()).toBe(0)
  expect(view.container.textContent).toContain("A link cannot carry pictures")
  expect(view.button("Copy image")).not.toBeNull()
  const src = view.container.querySelector("img")!.getAttribute("src")!
  await view.press("done")
  expect(view.closes()).toBe(1)
  await view.unmount()
  expect(revoked).toEqual([src])
  URL.revokeObjectURL = revoke
})

test("a removed photo is released and no longer keeps the dialog open", async () => {
  const view = await mount()
  await paste(picture())
  await view.press("remove")
  expect(view.container.querySelector("img")).toBeNull()
  await view.write(view.title(), "Blank screen")
  await view.press("open issue page")
  expect(view.closes()).toBe(1)
  await view.unmount()
})

test("a description too long for a link is copied, or shown when the clipboard refuses", async () => {
  const write = navigator.clipboard.writeText
  const long = "word ".repeat(3000)
  for (const refuses of [false, true]) {
    let copied: string | undefined
    navigator.clipboard.writeText = async (text) => {
      if (refuses) throw new Error("Clipboard unavailable")
      copied = text
    }
    const view = await mount()
    await view.write(view.title(), "Long one")
    await view.write(view.container.querySelector('textarea[aria-label="issue description"]')!, long)
    await view.press("open issue page")
    expect(view.closes()).toBe(0)
    const shown = view.container.querySelector<HTMLTextAreaElement>('textarea[aria-label="description to copy"]')
    if (refuses) expect(shown!.value).toBe(long)
    else {
      expect(copied).toBe(long)
      expect(view.container.textContent).toContain("on your clipboard")
    }
    await view.unmount()
  }
  navigator.clipboard.writeText = write
})

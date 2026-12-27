import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { DuckSpecSchema, WireFrameSchema } from "@duck/contracts"
import { act } from "react"

/**
 * The app's own page, drawn in a real document with a socket the test drives: whether a command
 * is sent before the link is live, and whether a "not connected" notice outlives its outage, are
 * both only visible where the startup effects run (§11).
 */

let unregister: () => Promise<void>
const realWebSocket = Reflect.get(globalThis, "WebSocket")

/** A socket nothing is sent through and nothing answers until the test says so. */
class FakeSocket {
  static readonly made: FakeSocket[] = []

  readonly sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((message: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number; reason?: string }) => void) | null = null
  onerror: (() => void) | null = null

  constructor(readonly url: string) {
    FakeSocket.made.push(this)
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.onclose?.({ code: 1000, reason: "the test closed it" })
  }

  /** The core's side of the handshake: the socket opens, and the app may now send. */
  open(): void {
    this.onopen?.()
  }

  /** The link slipping: whatever was in flight is answered as offline and the client retries. */
  drop(): void {
    this.onclose?.({ code: 1006, reason: "the link went away" })
  }

  /** Every command the app sent, in order, without the handshake's own auth frame. */
  commands(): string[] {
    return this.sent
      .map((data) => WireFrameSchema.parse(JSON.parse(data)).type)
      .filter((type) => type !== "auth")
  }
}

type Page = { socket: FakeSocket; text: () => string; close: () => Promise<void> }

/** Runs what the app queued, so a reply or an effect has landed before the test reads. */
async function settle(milliseconds = 0): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, milliseconds)
  await act(async () => {
    await promise
  })
}

/** Draws the app as the browser does, on the URL the launch reads its token from. */
async function renderApp() {
  FakeSocket.made.length = 0
  // Static imports cannot work: these modules read the document at load, and it exists only now.
  const { createRoot } = await import("react-dom/client")
  const { UiProvider } = await import("@duck/ui")
  const { App } = await import("./App")
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <UiProvider>
        <App />
      </UiProvider>,
    )
  })
  return {
    container,
    text: () => container.textContent ?? "",
    close: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

async function mountApp(): Promise<Page> {
  const page = await renderApp()
  const socket = FakeSocket.made[0]
  if (socket === undefined) throw new Error("the app opened no socket")
  return { ...page, socket }
}

/** The socket the link opened on its own retry, once it has. */
async function retried(): Promise<FakeSocket> {
  for (let waited = 0; waited < 4_000; waited += 50) {
    const next = FakeSocket.made[1]
    if (next !== undefined) return next
    await settle(50)
  }
  throw new Error("the link never retried")
}

beforeAll(async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register({ url: "http://127.0.0.1:5199/?token=test-token" })
  unregister = () => GlobalRegistrator.unregister()
  Reflect.set(globalThis, "WebSocket", FakeSocket)
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true)
})

afterAll(async () => {
  Reflect.set(globalThis, "WebSocket", realWebSocket)
  await unregister()
})

describe("the app's first moment", () => {
  test("asks the core nothing until the link is live, so no screen reports one it cannot reach", async () => {
    const page = await mountApp()
    try {
      await settle()
      // The socket has not opened: the app waits for it instead of asking and being told offline.
      expect(page.socket.commands()).toEqual([])
      expect(page.text()).not.toContain("the core is not connected")

      await act(async () => {
        page.socket.open()
      })
      await settle()

      expect(page.socket.commands()).toContain("providers.list")
      expect(page.socket.commands()).toContain("settings.get")
      expect(page.text()).not.toContain("the core is not connected")
    } finally {
      await page.close()
    }
  })

  test("drops a not-connected notice the moment the link is live again", async () => {
    const page = await mountApp()
    try {
      await act(async () => {
        page.socket.open()
      })
      await settle()

      // The link slips before the core answered: the reads in flight come back as offline.
      await act(async () => {
        page.socket.drop()
      })
      await settle()
      expect(page.text()).toContain("the core is not connected")

      const retry = await retried()
      await act(async () => {
        retry.open()
      })
      await settle()

      expect(page.text()).not.toContain("the core is not connected")
    } finally {
      await page.close()
    }
  })
})

type MockRoom = Awaited<ReturnType<typeof renderApp>> & {
  click: (label: string, index?: number) => Promise<void>
}

async function withMockRoom(check: (room: MockRoom) => Promise<void>) {
  const original = window.location.href
  window.history.replaceState(null, "", "/?mock=1")
  const page = await renderApp()
  try {
    await settle()
    const click = async (label: string, index = 0) => {
      const button = Array.from(page.container.querySelectorAll("button")).filter(
        (node) => node.textContent?.trim() === label,
      )[index]
      if (!button) throw new Error(`Missing button: ${label}`)
      await act(async () => button.click())
      await settle()
    }
    await check({ ...page, click })
  } finally {
    await page.close()
    window.history.replaceState(null, "", original)
  }
}

test("a draft keeps its original version and stays editable after a concurrent save", async () => {
  const { MOCK_DOCUMENTS } = await import("./connection/fixture")
  const page = await renderApp()
  try {
    const socket = FakeSocket.made[0]!
    const receive = async (frame: object) => {
      await act(async () => socket.onmessage?.({ data: JSON.stringify({ v: 1, ...frame }) }))
      await settle()
    }
    const spec = MOCK_DOCUMENTS.find((doc) => doc.kind === "duck-spec" && doc.id === "duck")!
    await act(async () => socket.open())
    await receive({
      type: "snapshot",
      payload: { documents: [spec], views: [], capabilities: [], tabTypes: [], renderers: [], home: "/demo" },
    })
    const click = async (label: string) => {
      const button = page.container.querySelector<HTMLElement>(`[aria-label="${label}"]`)
      if (!button) throw new Error(`Missing control ${label}`)
      await act(async () => button.click())
      await settle()
    }
    await click("library of ducks")
    await click("open duck settings")
    const rail = page.container.querySelector('[aria-label="sections"]')
    expect(rail?.querySelector('[aria-label="open debug views"]')).toBeTruthy()
    const name = page.container.querySelector<HTMLTextAreaElement>('[aria-label="duck name"]')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
      setter.call(name, "My unsaved name")
      name.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await receive({
      type: "patch",
      payload: { changes: [{ ...spec, version: 2, body: { ...DuckSpecSchema.parse(spec.body), name: "Other window" } }] },
    })
    const save = page.container.querySelector<HTMLElement>('[aria-label="save duck"]')
      ?? [...page.container.querySelectorAll("button")].find((button) => button.textContent === "save duck")
    if (!save) throw new Error("Missing save control")
    await act(async () => save.click())
    const sent = socket.sent.map((frame) => WireFrameSchema.parse(JSON.parse(frame)))
      .find((frame) => frame.type === "duck.save")
    if (!sent) throw new Error("The draft was never submitted")
    expect(sent.payload).toMatchObject({ expectedVersion: 1, spec: { name: "My unsaved name" } })
    await receive({ type: "reply", id: sent.id, ok: false, error: { code: "stale", message: "Version conflict" } })
    expect(page.text()).toContain("Version conflict")
    await click("Dismiss notice")
    expect(page.text()).not.toContain("Version conflict")
    expect(name.isConnected).toBe(true)
    expect(name.value).toBe("My unsaved name")
    expect(name.disabled).toBe(false)
  } finally {
    await page.close()
  }
})

test("Files and Pages keep the room navigation, conversation and unsent draft mounted", async () => {
  await withMockRoom(async ({ container, click }) => {
    const only = <T extends HTMLElement>(selector: string) => {
      const nodes = container.querySelectorAll<T>(selector)
      expect(nodes.length).toBe(1)
      return nodes.item(0)
    }
    const navigation = () => only('[aria-label="room views"]')
    const workspace = () => only('[aria-label="Channel workspace"]')
    const log = () => only('[role="log"][aria-label="room log"]')
    const composer = () => only<HTMLTextAreaElement>('textarea[aria-label="message"]')
    const strip = navigation()
    const rail = only('[role="navigation"][aria-label="sections"]')
    const sidebar = only('[aria-label="library"][role="complementary"]')
    const heading = only("header")
    const shell = workspace()
    const roomLog = log()
    const field = composer()
    const draft = "Explain this allocation"
    await act(async () => {
      // Use the native setter so React observes the input as a user edit.
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
      setter.call(field, draft)
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    const expectSameRoom = () => {
      expect(workspace() === shell).toBe(true)
      expect(navigation() === strip).toBe(true)
      expect(rail.isConnected && sidebar.isConnected && heading.isConnected).toBe(true)
      expect(log() === roomLog).toBe(true)
      expect(composer() === field).toBe(true)
      expect(field.value).toBe(draft)
    }
    const select = async (tab: string) => {
      const button = only(`[aria-label="${tab} tab"]`)
      await act(async () => button.click())
      await settle()
      expectSameRoom()
      expect(button.getAttribute("aria-pressed")).toBe("true")
    }
    const pages = '[aria-label="Pages in this chat"]'
    const files = only("#dock-files")
    const editorStatus = '[aria-label="Editor status"]'
    const filesHidden = () => files.closest<HTMLElement>(".dv-render-overlay")?.style.visibility === "hidden"
    const expectChatAlone = () => {
      expect(!!container.querySelector(editorStatus)).toBe(false)
      expect(filesHidden()).toBe(true)
      expect(!!field.closest("[hidden]")).toBe(false)
    }
    // Chat may already be active in the split. The room button still opens it on its own.
    await select("chat")
    expectChatAlone()
    await select("chat")
    expectChatAlone()
    await select("files")
    expect(only("#dock-files") === files).toBe(true)
    expect(filesHidden()).toBe(false)
    expect(only(editorStatus)).toBeTruthy()
    const toggle = only('[aria-label="Toggle navigation"]')
    const channels = only('[aria-label="sections"] [aria-label="channels"]')
    await act(async () => toggle.click())
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    expect(getComputedStyle(sidebar).display).toBe("none")
    expect(getComputedStyle(rail).display).not.toBe("none")
    expectSameRoom()
    await act(async () => channels.click())
    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    expect(getComputedStyle(sidebar).display).not.toBe("none")
    expectSameRoom()
    await act(async () => only('[aria-label="Hide chat"]').click())
    expectSameRoom()
    expect(!!field.closest("[hidden]")).toBe(true)
    await select("chat")
    expectChatAlone()
    await select("files")
    expect(!!field.closest("[hidden]")).toBe(true)
    await act(async () => only('[aria-label="Show chat"]').click())
    expectSameRoom()
    expect(!!field.closest("[hidden]")).toBe(false)
    await click("Pages 3")
    const directory = container.querySelector(pages)
    expect(!!directory).toBe(true)
    expectSameRoom()
    await select("chat")
    expect(container.querySelector(pages) === directory).toBe(true)

    // A docked draft belongs only to its channel, including after switching back.
    const openRoom = async (name: string) => {
      await act(async () => only(`[aria-label^="open ${name}"]`).click())
      await settle()
    }
    await openRoom("messages-catalog")
    expect(composer().value).toBe("")
    await openRoom("one-pass")
    expect(composer().value).toBe(draft)
  })
}, 15000)

test("unpinning a duck page keeps it in this chat's directory and allows repinning", async () => {
  await withMockRoom(async (page) => {
    const { click } = page
    const pinned = () => page.container.querySelector('[aria-label="walkthrough tab"]')
    expect(pinned()).not.toBeNull()
    await click("Pages 3")
    await click("Unpin")
    expect(pinned()).toBeNull()
    expect(page.text()).toContain("Canvas Duck")
    await click("Pin")
    expect(pinned()).not.toBeNull()
    await click("Unpin", 1)
    const notes = page.container.querySelector<HTMLButtonElement>('button[title="one-pass-explain"]')
    if (!notes) throw new Error("Missing notes page")
    await act(async () => notes.click())
    expect(page.text()).toContain("The walk, in plain words.")
  })
})

test("deleting a chat asks for confirmation and removes it from the sidebar", async () => {
  await withMockRoom(async (page) => {
    const confirm = window.confirm
    window.confirm = () => true
    try {
      const heading = page.container.querySelector(".channel-name")?.textContent?.trim()
      expect(heading).toBeTruthy()
      await page.click("Delete chat")
      expect(page.container.querySelector(".channel-name")?.textContent?.trim()).not.toBe(heading)
    } finally {
      window.confirm = confirm
    }
  })
})

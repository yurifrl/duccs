import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { DuckSpecSchema, SurfaceSchema, WireFrameSchema } from "@duck/contracts"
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

type Page = Awaited<ReturnType<typeof renderApp>> & { socket: FakeSocket }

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

async function mountDuckPanel(production = false) {
  const { MOCK_DOCUMENTS } = await import("./connection/fixture")
  const page = await mountApp()
  const { socket, container } = page
  const receive = async (frame: object) => {
    await act(async () => socket.onmessage?.({ data: JSON.stringify({ v: 1, ...frame }) }))
    await settle()
  }
  const click = async (label: string) => {
    const button = container.querySelector<HTMLElement>(`[aria-label="${label}"]`)
    if (!button) throw new Error(`Missing control ${label}`)
    await act(async () => button.click())
    await settle()
  }
  const spec = MOCK_DOCUMENTS.find((doc) => doc.kind === "duck-spec" && doc.id === "duck")!
  const builtIn = { ...spec, body: { ...DuckSpecSchema.parse(spec.body), bundled: true } }
  const room = MOCK_DOCUMENTS.filter((doc) => doc.id === "one-pass" || doc.id === "one-pass-files")
  await act(async () => socket.open())
  await receive({
    type: "snapshot",
    payload: {
      documents: production ? [...room, builtIn] : [spec],
      views: [], capabilities: [], tabTypes: [], renderers: [],
      ...(production ? { storageMode: "production" } : { home: "/demo" }),
    },
  })
  const frames = () => socket.sent.map((raw) => WireFrameSchema.parse(JSON.parse(raw)))
  return { ...page, receive, click, spec, frames }
}

test("built-in ducks stay visible and locked. Only a new personal copy can be saved", async () => {
  const { container, click, socket, frames, close } = await mountDuckPanel(true)
  try {
    await click("library of ducks")
    const builtIns = container.querySelector('[aria-label="built-in ducks"]')
    expect(builtIns?.textContent).toContain("duck")
    expect(builtIns?.querySelector('[role="switch"]')).toBeNull()
    expect(container.querySelector('[aria-label="loaded plugins"]')).toBeNull()
    expect(container.querySelector('[aria-label="installed skills"]')).toBeNull()
    await click("View duck")
    const name = () => container.querySelector<HTMLTextAreaElement>('[aria-label="duck name"]')!
    expect(name().disabled).toBe(true)
    expect(container.querySelector('[aria-label="save duck"]')).toBeNull()
    expect(socket.commands()).not.toContain("duck.versions")
    await click("Customize a copy")
    expect(name().value).toBe("duck copy")
    expect(name().disabled).toBe(false)
    expect(container.querySelector('[aria-label="open the memories"]')).toBeNull()
    await click("save duck")
    const save = frames().find((frame) => frame.type === "duck.save")
    expect(save?.payload).toMatchObject({ duckId: "duck-copy", expectedVersion: 0, spec: { origin: "custom" } })
    expect(JSON.stringify(save?.payload)).not.toContain("bundled")
    expect(socket.commands()).not.toContain("room.roster.add")
  } finally {
    await close()
  }
})

test("opening a built-in duck protects a new personal draft", async () => {
  const { container, click, socket, close } = await mountDuckPanel(true)
  try {
    await click("library of ducks")
    await click("Create duck")
    const name = container.querySelector<HTMLTextAreaElement>('[aria-label="duck name"]')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
      setter.call(name, "Private draft")
      name.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await click("open duck settings")
    await click("keep editing")
    expect(name.isConnected).toBe(true)
    expect(name.value).toBe("Private draft")
    await click("open duck settings")
    await click("don't save")
    expect(container.querySelector('[aria-label="Customize a copy"]')).toBeTruthy()
    expect(socket.commands()).not.toContain("duck.save")
  } finally {
    await close()
  }
})

test("a channel import is previewed in the browser and joins that channel only after saving", async () => {
  const { container, click, receive, socket, frames, close } = await mountDuckPanel(true)
  try {
    const panel = container.querySelector<HTMLDivElement>(".channel-members")!
    panel.hidePopover = () => {}
    await click("add a duck to this channel")
    expect(panel.querySelector('[aria-label="Create duck"]')).toBeTruthy()
    const input = panel.querySelector<HTMLInputElement>('input[type="file"]')!
    const choose = async (content: string) => {
      const files = new DataTransfer()
      files.items.add(new File([content], "helper.duck.json"))
      input.files = files.files
      await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })) })
      await settle()
    }
    await choose("{}")
    expect(panel.querySelector('[role="alert"]')?.textContent).toContain("Check the duck definition")
    await choose(JSON.stringify({ name: "Helper", instructions: "Help with edits." }))
    expect(container.querySelector<HTMLTextAreaElement>('[aria-label="duck name"]')?.value).toBe("Helper")
    expect(socket.commands()).not.toContain("duck.import")
    expect(socket.commands()).not.toContain("duck.save")
    await click("save duck")
    const save = frames().find((frame) => frame.type === "duck.save")!
    expect(save.payload).toMatchObject({ duckId: "helper", expectedVersion: 0 })
    expect(socket.commands()).not.toContain("room.roster.add")
    await receive({ type: "reply", id: save.id, ok: true, payload: null })
    const add = frames().find((frame) => frame.type === "room.roster.add")
    expect(add?.payload).toEqual({ roomId: "one-pass", duckId: "helper" })
  } finally {
    await close()
  }
})

test("a draft keeps its original version and stays editable after a concurrent save", async () => {
  const page = await mountDuckPanel()
  const { socket, click, receive, spec } = page
  try {
    await click("library of ducks")
    await click("open duck settings")
    const header = page.container.querySelector("header[data-window-titlebar]")
    expect(header?.querySelector('[aria-label="open debug views"]')).toBeTruthy()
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
    const workspace = () => only('[aria-label="Chat workspace"]')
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

test("a channel opens on the page left open there, or on its chat, never on files", async () => {
  await withMockRoom(async ({ container, click }) => {
    const press = async (selector: string) => {
      const target = container.querySelector<HTMLElement>(selector)
      if (!target) throw new Error(`Missing control ${selector}`)
      await act(async () => target.click())
      await settle()
    }
    const tab = (name: string) => press(`[aria-label="${name} tab"]`)
    const leaveAndReturn = async () => {
      await press('[aria-label^="open messages-catalog"]')
      await press('[aria-label^="open one-pass"]')
    }
    const pressed = (name: string) =>
      container.querySelector(`[aria-label="${name} tab"]`)?.getAttribute("aria-pressed")
    const expectChatAlone = () => {
      expect(pressed("chat")).toBe("true")
      expect(!!container.querySelector('[aria-label="Editor status"]')).toBe(false)
    }

    expectChatAlone()
    // A saved arrangement whose main group shows files does not bring files up either.
    await tab("files")
    await click("Reset layout")
    await leaveAndReturn()
    expectChatAlone()

    await tab("walkthrough")
    await leaveAndReturn()
    expect(pressed("walkthrough")).toBe("true")
    await tab("files")
    await leaveAndReturn()
    expect(pressed("walkthrough")).toBe("true")

    await tab("chat")
    await leaveAndReturn()
    expectChatAlone()
  })
}, 15000)

test("Pages labels the latest publication even when older versions arrive first", async () => {
  const { MOCK_DOCUMENTS } = await import("./connection/fixture")
  const current = MOCK_DOCUMENTS.find((doc) => doc.id === "surface/one-pass-canvas")!
  const surface = SurfaceSchema.parse(current.body)
  const older = { ...current, id: `${current.id}/1`, body: { ...surface, version: 1 } }
  const page = await renderApp()
  try {
    const socket = FakeSocket.made[0]!
    await act(async () => socket.open())
    await act(async () => socket.onmessage?.({ data: JSON.stringify({
      v: 1, type: "snapshot",
      payload: {
        documents: [older, ...MOCK_DOCUMENTS], views: [], capabilities: [],
        tabTypes: [], renderers: [], home: "/demo",
      },
    }) }))
    await settle()
    const pages = Array.from(page.container.querySelectorAll("button"))
      .find((node) => node.textContent?.trim() === "Pages 3")
    if (!pages) throw new Error("Missing Pages directory")
    await act(async () => pages.click())
    await settle()
    const label = page.container.querySelector('[aria-label="Pages in this chat"]')?.textContent
    expect(label).toContain(`canvas.json-render · v${surface.version}`)
  } finally {
    await page.close()
  }
})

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
      const heading = page.container.querySelector(".screen-name")?.textContent?.trim()
      expect(heading).toBeTruthy()
      await page.click("Channel settings")
      await page.click("Delete chat")
      expect(page.container.querySelector(".screen-name")?.textContent?.trim()).not.toBe(heading)
    } finally {
      window.confirm = confirm
    }
  })
})

describe("a reply in the open room", () => {
  const ROOM = "one-pass"
  const landed = (at: number) => ({ type: "patch", payload: { changes: [
    { kind: "room-log-segment", id: `${ROOM}:1`, version: at, body: { roomId: ROOM, index: 1, messages: [
      { id: `m${at}`, roomId: ROOM, author: "duck", at, parts: [{ type: "text", text: "quack" }] },
    ] } },
    { kind: "room-log-index", id: ROOM, version: at, body: {
      roomId: ROOM, segments: [{ index: 1, count: 1, bytes: 1 }], last: { messageId: `m${at}`, at, preview: "quack" },
    } },
    { kind: "unread", id: `${ROOM}:chat`, version: at, body: { roomId: ROOM, tabId: "chat", at } },
  ] } })
  const show = (state: "visible" | "hidden") => act(async () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: state })
    document.dispatchEvent(new Event("visibilitychange"))
  })

  test("is marked read as it lands, each time, and not again for the same one", async () => {
    const { receive, frames, close } = await mountDuckPanel(true)
    const reads = () => frames().filter((frame) => frame.type === "room.read").map((frame) => frame.payload)
    try {
      expect(reads()).toEqual([])
      await receive(landed(10))
      expect(reads()).toEqual([{ roomId: ROOM }])
      // A second reply before the core has answered the first read still gets its own.
      await receive(landed(20))
      await receive({ type: "patch", payload: { changes: [] } })
      expect(reads()).toHaveLength(2)
    } finally {
      await close()
    }
  })

  test("stays unread while the person looks elsewhere, and is read when they are back", async () => {
    const { click, receive, frames, close } = await mountDuckPanel(true)
    const reads = () => frames().filter((frame) => frame.type === "room.read")
    try {
      await show("hidden")
      await receive(landed(10))
      expect(reads()).toHaveLength(0)
      await click("library of ducks")
      await show("visible")
      expect(reads()).toHaveLength(0)
      await click("channels")
      expect(reads()).toHaveLength(1)
    } finally {
      Reflect.deleteProperty(document, "visibilityState")
      await close()
    }
  })
})

test("a thread reply mentions a duck like the channel does, and keeps its own draft", async () => {
  const { container, click, receive, frames, close } = await mountDuckPanel(true)
  const field = (label: string) => container.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!
  const message = (id: string, more: object) => ({ id, roomId: "one-pass", author: "you", at: 10, parts: [], ...more })
  try {
    await receive({ type: "patch", payload: { changes: [
      { kind: "room-log-segment", id: "one-pass:1", version: 10, body: { roomId: "one-pass", index: 1, messages: [
        message("root", { parts: [{ type: "text", text: "quack" }] }),
        message("answer", { threadRoot: "root", refs: [{ kind: "file", id: "src/pond.ts" }] }),
      ] } },
      { kind: "room-log-index", id: "one-pass", version: 10, body: {
        roomId: "one-pass", segments: [{ index: 1, count: 2, bytes: 1 }],
        last: { messageId: "answer", at: 10, preview: "" },
      } },
    ] } })
    await click("reply in thread")
    expect(container.querySelector('[aria-label="thread panel"]')!.textContent).toContain("src/pond.ts")
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
      setter.call(field("reply"), "@du")
      field("reply").dispatchEvent(new Event("input", { bubbles: true }))
    })
    const enter = () => act(async () => {
      field("reply").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    })
    await enter()
    expect(field("reply").value).toBe("@duck ")
    expect(field("message").value).toBe("")
    await enter()
    await settle()
    const posted = frames().filter((frame) => frame.type === "message.post").map((frame) => frame.payload)
    expect(posted).toMatchObject([{ text: "@duck", threadRoot: "root", refs: [{ kind: "duck", id: "duck" }] }])
  } finally {
    await close()
  }
})

test("one header and one menu fold follow the person across sections and reloads", async () => {
  const find = (page: MockRoom, selector: string) => page.container.querySelector<HTMLElement>(selector)
  const press = async (page: MockRoom, selector: string) => {
    await act(async () => find(page, selector)!.click())
    await settle()
  }
  const title = (page: MockRoom) => find(page, "header .screen-name")?.textContent
  const strip = (page: MockRoom) => find(page, ".collapsed-channels")
  const section = (name: string) => `[aria-label="sections"] [aria-label="${name}"]`
  const toggle = '[aria-label="Toggle navigation"]'
  try {
    await withMockRoom(async (page) => {
      const channel = title(page)
      await press(page, section("library of ducks"))
      expect(title(page)).toBe("Library")
      expect(strip(page)).toBeNull()
      await press(page, toggle)
      expect(strip(page)).toBeTruthy()
      await press(page, section("settings"))
      expect(title(page)).toBe("Settings")
      expect(strip(page)).toBeTruthy()
      // A press on the strip opens that channel, which is folded like the screen it came from.
      await press(page, '.collapsed-channels nav[aria-label="channels"] [aria-current], .collapsed-channels nav[aria-label="channels"] button')
      expect(title(page)).toBe(channel)
      expect(find(page, toggle)?.getAttribute("aria-expanded")).toBe("false")
    })
    await withMockRoom(async (page) => {
      expect(find(page, toggle)?.getAttribute("aria-expanded")).toBe("false")
      expect(strip(page)).toBeTruthy()
    })
  } finally {
    localStorage.removeItem("duck.sideMenu")
  }
})

describe("a direct message", () => {
  const DIRECT = {
    kind: "room", id: "room_dm", version: 1,
    body: { id: "room_dm", kind: "direct", name: "old name", duckIds: ["duck"], fanOutPerSave: 4 },
  }
  const headingOf = (container: HTMLElement) => container.querySelector(".screen-name")?.textContent
  const button = (container: HTMLElement, label: string) =>
    Array.from(container.querySelectorAll("button")).find((node) => node.textContent?.trim() === label)

  test("opens from a duck's sheet once its room arrives, even when the reply comes first", async () => {
    const { container, click, receive, frames, close } = await mountDuckPanel(true)
    try {
      await click("library of ducks")
      await click("open duck settings")
      await click("message duck")
      const open = frames().find((frame) => frame.type === "room.direct.open")!
      expect(open.payload).toEqual({ duckId: "duck" })
      await receive({ type: "reply", id: open.id, ok: true, payload: DIRECT.body })
      expect(frames().some((frame) => frame.type === "room.open" && JSON.stringify(frame.payload).includes("room_dm"))).toBe(false)
      await receive({ type: "patch", payload: { changes: [DIRECT] } })
      // The duck's own name, not the one the room was stored under.
      expect(headingOf(container)).toBe("duck")
      expect(container.querySelector('[aria-label="duck sheet for duck"]')).toBeNull()
      const last = frames().filter((frame) => frame.type === "room.open").at(-1)
      expect(last?.payload).toEqual({ roomId: "room_dm" })
    } finally {
      await close()
    }
  })

  test("one press in the list of ducks opens it, and closes the list", async () => {
    const { container, click, receive, frames, close } = await mountDuckPanel(true)
    const dialog = () => container.querySelector('[role="dialog"][aria-label="start a direct message"]')
    try {
      await click("start a direct message")
      const search = container.querySelector<HTMLTextAreaElement>('[aria-label="search ducks"]')!
      const type = async (text: string) => act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
        setter.call(search, text)
        search.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await type("no such duck")
      expect(dialog()?.textContent).toContain("No duck matches.")
      await type("DUCK")
      await click("message duck")
      expect(dialog()).toBeNull()
      const open = frames().find((frame) => frame.type === "room.direct.open")!
      expect(open.payload).toEqual({ duckId: "duck" })
      await receive({ type: "patch", payload: { changes: [DIRECT] } })
      await receive({ type: "reply", id: open.id, ok: true, payload: DIRECT.body })
      expect(headingOf(container)).toBe("duck")
    } finally {
      await close()
    }
  })

  test("a refusal is shown, and the person stays where they were", async () => {
    const { container, click, receive, frames, close } = await mountDuckPanel(true)
    try {
      await click("library of ducks")
      await click("open duck settings")
      await click("message duck")
      const open = frames().find((frame) => frame.type === "room.direct.open")!
      await receive({ type: "reply", id: open.id, ok: false, error: { code: "invalid", message: "No such duck." } })
      expect(container.querySelector(".app-notice")?.textContent).toContain("No such duck.")
      await click("channels")
      expect(headingOf(container)).toBe("#one-pass")
    } finally {
      await close()
    }
  })

  test("leaving an edited duck for its direct message asks about the draft first", async () => {
    const { container, click, socket, close } = await mountDuckPanel()
    try {
      await click("library of ducks")
      await click("open duck settings")
      const name = container.querySelector<HTMLTextAreaElement>('[aria-label="duck name"]')!
      const type = async (text: string) => act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
        setter.call(name, text)
        name.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await type("Draft")
      await click("message Draft")
      await click("keep editing")
      expect(name.value).toBe("Draft")
      expect(socket.commands()).not.toContain("room.direct.open")
      await click("message Draft")
      await click("don't save")
      expect(socket.commands()).toContain("room.direct.open")
      expect(socket.commands()).not.toContain("duck.save")
    } finally {
      await close()
    }
  })

  test("deleting it names the chat, not the duck, with and without linked files", async () => {
    const { container, click, receive, close } = await mountDuckPanel(true)
    const confirm = window.confirm
    const asked: string[] = []
    window.confirm = (text) => { asked.push(text ?? ""); return false }
    const press = async () => {
      await act(async () => button(container, "Delete chat")!.click())
      await settle()
    }
    try {
      await receive({ type: "patch", payload: { changes: [DIRECT] } })
      await click("open direct message with duck")
      await press()
      expect(asked).toHaveLength(1)
      expect(asked[0]).toStartWith("Delete direct message with duck? ")
      const id = crypto.randomUUID()
      await receive({ type: "patch", payload: { changes: [
        { kind: "library-file", id, version: 1, body: { id, name: "draft.md", roomIds: ["room_dm"] } },
      ] } })
      await press()
      expect(document.querySelector("dialog.file-dialog")?.textContent).toContain("Delete direct message with duck?")
    } finally {
      window.confirm = confirm
      await close()
    }
  })

  test("is not the first view while there is a channel, and has no channel controls", async () => {
    const { MOCK_DOCUMENTS } = await import("./connection/fixture")
    const page = await mountApp()
    const { container, socket } = page
    try {
      const kept = MOCK_DOCUMENTS.filter(({ id }) => ["one-pass", "one-pass-files", "duck"].includes(id))
      await act(async () => socket.open())
      await act(async () => socket.onmessage?.({ data: JSON.stringify({
        v: 1, type: "snapshot",
        payload: { documents: [DIRECT, ...kept], views: [], capabilities: [], tabTypes: [], renderers: [], home: "/demo" },
      }) }))
      await settle()
      expect(headingOf(container)).toBe("#one-pass")
      expect(button(container, "Channel settings")).toBeDefined()
      const list = container.querySelector('[role="navigation"][aria-label="direct messages"]')!
      await act(async () => list.querySelector<HTMLElement>('[aria-label="open direct message with duck"]')!.click())
      await settle()
      expect(headingOf(container)).toBe("duck")
      expect(button(container, "Channel settings")).toBeUndefined()
      expect(container.querySelector(".channel-members")).toBeNull()
      expect(button(container, "Delete chat")).toBeDefined()
      await act(async () => button(container, "Duck settings")!.click())
      await settle()
      expect(container.querySelector('[aria-label="duck sheet for duck"]')).toBeTruthy()
    } finally {
      await page.close()
    }
  })
})

for (const remove of [false, true]) {
  test("production chat deletion " + (remove ? "includes only reviewed private files" : "keeps all linked files by default"), async () => {
    const { MOCK_DOCUMENTS } = await import("./connection/fixture")
    const page = await mountApp()
    const { socket } = page
    const id = crypto.randomUUID()
    const roomId = "one-pass"
    const file = (id: string, name: string, roomIds = [roomId]) => ({
      kind: "library-file", id, version: 7, body: { id, name, roomIds },
    })
    const draft = file(id, "draft.md")
    const shared = file(crypto.randomUUID(), "team.md", [roomId, "other"])
    const click = async (label: string) => {
      const button = [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === label)
      if (!button) throw new Error("Missing button " + label)
      await act(async () => button.click())
      await settle()
    }
    const receive = async (frame: object) => {
      await act(async () => socket.onmessage?.({ data: JSON.stringify({ v: 1, ...frame }) }))
      await settle()
    }
    try {
      await act(async () => socket.open())
      await receive({ type: "snapshot", payload: {
        documents: [...MOCK_DOCUMENTS.filter(doc => doc.id === roomId || doc.id === "one-pass-files"), draft, shared],
        views: [], capabilities: [], tabTypes: [], renderers: [], storageMode: "production",
      } })
      expect(socket.commands()).not.toContain("watch.get")
      expect(page.container.querySelector('[aria-label="marketplace"]')).toBeNull()
      expect(page.container.querySelectorAll('[aria-label^="Channel ducks"]')).toHaveLength(1)
      await click("Channel settings")
      await click("Delete chat")
      // Escape on the confirmation closes it and leaves the settings it was opened from.
      const dialogs = () => document.querySelectorAll<HTMLDialogElement>("dialog.file-dialog")
      expect(dialogs()).toHaveLength(2)
      await act(async () => {
        dialogs()[1]!.dispatchEvent(new Event("cancel", { cancelable: true }))
      })
      await settle()
      expect(dialogs()).toHaveLength(1)
      await click("Delete chat")
      const checkbox = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!
      expect(checkbox.checked).toBe(false)
      expect(document.body.textContent).toContain("1 shared file stays linked elsewhere")
      if (remove) {
        await act(async () => checkbox.click())
        await receive({ type: "patch", payload: { changes: [
          { ...draft, version: 8 }, file(crypto.randomUUID(), "arrived-later.md"),
        ] } })
      }
      await click(remove ? "Delete chat and files" : "Delete chat, keep files")
      const sent = socket.sent.map(raw => WireFrameSchema.parse(JSON.parse(raw))).filter(frame => frame.type === "room.delete")
      expect(sent).toHaveLength(1)
      expect(sent[0]?.payload).toEqual(remove ? { roomId, deleteFiles: [{ id, version: 7 }] } : { roomId })
    } finally {
      await page.close()
    }
  })
}

describe("production access", () => {
  type RequestLog = { url: URL; init: RequestInit }

  async function mountAccess(
    answer: (request: RequestLog) => Response | Promise<Response>,
    query = "",
    markAuth = true,
  ) {
    const original = window.location.href
    const replace = window.location.replace
    const network = globalThis.fetch
    const base = document.createElement("base")
    base.dataset.storage = "production"
    if (markAuth) base.dataset.auth = "token"
    document.head.append(base)
    window.history.replaceState(null, "", "/" + query)
    const requests: RequestLog[] = []
    const redirects: string[] = []
    window.location.replace = (url) => { redirects.push(String(url)) }
    Reflect.set(globalThis, "fetch", async (input: string, init: RequestInit) => {
      const request = { url: new URL(input, window.location.origin), init }
      requests.push(request)
      return answer(request)
    })
    const page = await renderApp()
    await settle()
    const click = async (label: string) => {
      const node = [...page.container.querySelectorAll<HTMLElement>('button, [role="button"]')]
        .find(node => node.getAttribute("aria-label") === label || node.textContent === label)
      if (!node) throw new Error("Missing control " + label)
      await act(async () => node.click())
      await settle()
    }
    const field = (name: string) => {
      const input = page.container.querySelector<HTMLInputElement>(`[name="${name}"]`)
      if (!input) throw new Error("Missing field " + name)
      return input
    }
    const submit = async () => {
      await act(async () => page.container.querySelector("form")!.requestSubmit())
      await settle()
    }
    const settings = async () => {
      await click("settings")
      expect(page.text()).toContain("Sign out")
    }
    return {
      ...page, click, field, submit, settings, requests, redirects,
      async [Symbol.asyncDispose]() {
        await page.close()
        Reflect.set(globalThis, "fetch", network)
        window.location.replace = replace
        base.remove()
        window.history.replaceState(null, "", original)
      },
    }
  }


  const anonymous = (password = false, google = false) =>
    Response.json({ mode: "token", authenticated: false, password, google })
  const active = (options: object = {}) => Response.json({
    mode: "token", authenticated: true, password: true, google: true,
    method: "google", token: "short-lived-session", identity: "reader@example.com", ...options,
  })
  const operator = (settings = { password: "unset", google: "unset" }) => active({
    method: "token", identity: undefined,
    password: settings.password === "saved", google: settings.google === "saved", settings,
  })
  const noContent = () => new Response(null, { status: 204 })
  const failure = (status: number) => new Response("unsafe-server-response", { status })
  const sessionHeaders = { "Content-Type": "application/json", "X-DUCC-Session": "short-lived-session" }
  const settingsLabel = '[aria-label="Sign-in settings"]'

  test("token is primary on production bases, including those without a data-auth attribute", async () => {
    for (const markAuth of [false, true]) {
      let signedIn = false
      await using page = await mountAccess(({ url }) => {
        if (url.pathname === "/auth/session") return signedIn ? operator() : anonymous()
        signedIn = true
        return noContent()
      }, "?token=deployment-credential&pages=https://ignored.example", markAuth)
      expect(page.requests).toHaveLength(1)
      expect(FakeSocket.made).toHaveLength(0)
      expect(page.text()).not.toContain("Sample data")
      expect(page.text()).not.toContain("Google")
      expect(page.container.querySelector(".auth-switch")).toBeNull()
      const field = page.field("token")
      expect(field.type).toBe("password")
      expect(field.value).toBe("deployment-credential")
      expect(window.location.href).not.toContain("deployment-credential")
      await page.submit()
      expect(page.requests.map(({ url }) => url.pathname)).toEqual(["/auth/session", "/auth/token", "/auth/session"])
      expect(page.requests[1]!.init).toMatchObject({
        method: "POST", credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store",
        referrerPolicy: "origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "deployment-credential" }),
      })
      const socket = FakeSocket.made[0]!
      await act(async () => socket.open())
      expect(JSON.parse(socket.sent[0]!)).toMatchObject({ type: "auth", payload: { token: "short-lived-session" } })
      expect(socket.url).not.toContain("deployment-credential")
      expect(page.container.innerHTML).not.toContain("deployment-credential")
      expect(page.container.innerHTML).not.toContain("short-lived-session")
      await page.settings()
      await page.click("Sign out")
      expect(page.field("token").value).toBe("")
    }
  })

  test("disabled alternatives do not block a short loopback token or expose it on logout", async () => {
    let signedIn = false
    await using page = await mountAccess(({ url }) => {
      if (url.pathname === "/auth/session") return signedIn
        ? operator({ password: "disabled", google: "disabled" }) : anonymous()
      signedIn = url.pathname === "/auth/token"
      return noContent()
    }, "?token=dev&auth=failed")
    expect(page.text()).toContain("Google sign-in is unavailable")
    expect(page.container.querySelector(".auth-switch, a[href='/auth/login']")).toBeNull()
    expect(window.location.search).toBe("")
    expect(page.field("token").value).toBe("dev")
    expect(page.requests).toHaveLength(1)
    await page.submit()
    expect(page.requests[1]?.init.body).toBe(JSON.stringify({ token: "dev" }))
    await page.settings()
    expect(page.container.querySelector(settingsLabel)?.querySelector("button")).toBeNull()
    await page.click("Sign out")
    expect(page.requests.at(-1)?.init).toMatchObject({ headers: sessionHeaders, body: "{}" })
    expect(page.field("token").value).toBe("")
    expect(page.text()).not.toContain("Google sign-in is unavailable")
  })

  test("a public address drops URL credentials and only offers Google if the server advertises it", async () => {
    const original = window.location.href
    const browser = (window as unknown as { happyDOM: { setURL: (value: string) => void } }).happyDOM
    browser.setURL("https://duck.example.test/")
    try {
      await using page = await mountAccess(() => anonymous(false, true), "?auth=failed&token=untrusted")
      expect(page.field("token").value).toBe("")
      expect(page.text()).toContain("Google sign-in failed")
      const google = page.container.querySelector("a")!
      expect(google.href).toBe("https://duck.example.test/auth/login")
      expect(google.target).toBe("_top")
      expect(google.textContent).toBe("Sign in with Google")
      expect(page.requests[0]?.url.href).toBe("https://duck.example.test/auth/session")
      expect(window.location.search).toBe("")
      expect(FakeSocket.made).toHaveLength(0)
    } finally {
      browser.setURL(original)
    }
  })

  test("password sign-in supports password managers, preserves spaces and leaves admin controls out", async () => {
    let status = 401
    let signedIn = false
    await using page = await mountAccess(({ url }) => {
      if (url.pathname === "/auth/session") return signedIn
        ? active({ method: "password", identity: "Alice", settings: { password: "saved", google: "saved" } })
        : anonymous(true, true)
      signedIn = status === 204
      return signedIn ? noContent() : failure(status)
    })
    page.field("token").value = "operator-secret"
    await page.submit()
    expect(page.text()).toContain("Check your server access token")
    await page.click("Password")
    expect(page.container.querySelector('[name="token"]')).toBeNull()
    expect(page.field("username").autocomplete).toBe("username")
    expect(page.field("password").autocomplete).toBe("current-password")
    expect(page.field("password").type).toBe("password")
    expect(page.field("password").value).toBe("")
    page.field("username").value = "  Alice  "
    page.field("password").value = " with spaces "
    await page.submit()
    expect(page.text()).toContain("Check your username and password")
    expect(page.text()).not.toContain("unsafe-server-response")
    expect(page.requests.at(-1)?.url.pathname).toBe("/auth/password")
    expect(JSON.parse(String(page.requests.at(-1)?.init.body))).toEqual({ username: "Alice", password: " with spaces " })
    status = 429
    await page.submit()
    expect(page.text()).toContain("Too many attempts")
    expect(FakeSocket.made).toHaveLength(0)
    status = 204
    await page.submit()
    await page.settings()
    expect(page.text()).toContain("Password · Alice")
    expect(page.container.querySelector(settingsLabel)).toBeNull()
    expect(page.text()).not.toContain("Remove Google")
    expect(page.text()).not.toContain("Change password")
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("an unverified or malformed session never mounts the workspace", async () => {
    let count = 0
    await using page = await mountAccess(() => {
      if (++count === 1) return failure(503)
      if (count === 2) return active({ token: undefined })
      return anonymous()
    })
    expect(page.text()).toContain("Can’t check your session")
    expect(page.text()).not.toContain("unsafe-server-response")
    await page.click("Retry")
    expect(page.text()).toContain("Can’t check your session")
    await page.click("Retry")
    expect(page.text()).toContain("Server access token")
    expect(FakeSocket.made).toHaveLength(0)
  })

  test("a successful POST needs a verified cookie session for the chosen method", async () => {
    let checks = 0
    await using page = await mountAccess(({ url }) => {
      if (url.pathname !== "/auth/session") return noContent()
      return ++checks < 3 ? anonymous(false, true) : active()
    })
    for (const token of ["blocked-cookie", "changed-in-another-tab"]) {
      page.field("token").value = token
      await page.submit()
      expect(page.text()).toContain("Couldn’t verify this sign-in")
      expect(page.field("token").value).toBe("")
      expect(FakeSocket.made).toHaveLength(0)
    }
  })

  test("an operator returns directly to Settings after Google verification failed", async () => {
    await using page = await mountAccess(() => operator(), "?auth=failed")
    expect(window.location.search).toBe("")
    expect(page.text()).toContain("Google verification failed")
    expect(page.text()).toContain("Set up Google")
    expect(page.text()).toContain("Sign out")
    expect(page.container.querySelector('[name="clientSecret"]')).toBeNull()
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("production Settings show the server storage mode before the socket delivers its first snapshot", async () => {
    await using page = await mountAccess(() => operator())
    await page.settings()
    const socket = FakeSocket.made[0]!
    expect(socket.sent).toEqual([])
    expect(page.text()).toContain("Production · PostgreSQL")
    expect(page.text()).not.toContain("SQLite")
    expect(page.text()).not.toContain("the core is not connected")

    await act(async () => socket.open())
    await settle()
    const reads = () => socket.commands().filter(name => name === "providers.list" || name === "settings.get").sort()
    expect(reads()).toEqual(["providers.list", "settings.get"])
    await page.click("channels")
    await page.settings()
    expect(reads()).toEqual(["providers.list", "providers.list", "settings.get", "settings.get"])
  })

  test("a changed identity with a fresh cookie cannot replace an open workspace", async () => {
    let replacement = false
    await using page = await mountAccess(() => replacement ? operator() : active({
      settings: { password: "saved", google: "saved" },
    }))
    await page.settings()
    expect(page.container.querySelector(settingsLabel)).toBeNull()
    replacement = true
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    await settle()
    expect(page.text()).toContain("Your session ended")
    expect(page.container.querySelector(settingsLabel)).toBeNull()
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("password setup validates input, supports Escape, and refreshes settings without recreating the socket", async () => {
    let username: string | undefined
    await using page = await mountAccess(({ url, init }) => {
      if (url.pathname === "/auth/session") return active({
        method: "token", identity: undefined, password: !!username, google: false,
        settings: { password: username ? "saved" : "unset", username, google: "unset" },
      })
      username = url.pathname === "/auth/password/remove" ? undefined : JSON.parse(String(init.body)).username
      return noContent()
    })
    await page.settings()
    expect(page.text()).toContain("Server token")
    await page.click("Set password")
    const input = page.field("password")
    expect(input.type).toBe("password")
    expect(input.autocomplete).toBe("new-password")
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })) })
    expect(page.container.querySelector('[name="password"]')).toBeNull()
    expect(document.activeElement?.textContent).toBe("Set password")
    await page.click("Set password")
    page.field("username").value = "  password-example  "
    for (const invalid of ["too short", "password-example", " ".repeat(20), "x".repeat(257)]) {
      page.field("password").value = invalid
      await page.submit()
      expect(page.text()).toContain("Choose a password")
    }
    expect(page.requests).toHaveLength(1)
    const password = " keep spaces inside and out "
    page.field("password").value = password
    await page.submit()
    expect(page.requests.map(({ url }) => url.pathname))
      .toEqual(["/auth/session", "/auth/password/save", "/auth/session"])
    expect(page.requests[1]?.init).toMatchObject({ headers: sessionHeaders, method: "POST" })
    expect(JSON.parse(String(page.requests[1]?.init.body))).toEqual({ username: "password-example", password })
    expect(page.text()).toContain("Password saved.")
    expect(page.text()).toContain("password-example")
    expect(page.container.innerHTML).not.toContain(password)
    await page.click("Change password")
    expect(page.field("username").value).toBe("password-example")
    expect(page.field("password").value).toBe("")
    page.field("username").value = "reader"
    page.field("password").value = "another different password"
    await page.submit()
    expect(page.text()).toContain("Enabled · reader")
    await page.click("Remove password")
    await page.click("Cancel")
    expect(page.requests).toHaveLength(5)
    await page.click("Remove password")
    await page.click("Confirm removal")
    expect(page.requests[5]?.url.pathname).toBe("/auth/password/remove")
    expect(page.requests[5]?.init).toMatchObject({ headers: sessionHeaders, body: "{}" })
    expect(page.text()).toContain("Set password")
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("environment and disabled methods have no edit actions, and stale settings are rechecked", async () => {
    let locked = false
    await using page = await mountAccess(({ url }) => {
      if (url.pathname === "/auth/session") return operator(locked
        ? { password: "environment", google: "disabled" }
        : { password: "unset", google: "saved" })
      locked = true
      return failure(409)
    })
    await page.settings()
    await page.click("Remove Google")
    await page.click("Confirm removal")
    expect(page.requests[1]?.url.pathname).toBe("/auth/google/remove")
    expect(page.requests[1]?.init).toMatchObject({ headers: sessionHeaders, body: "{}" })
    expect(page.requests[2]?.url.pathname).toBe("/auth/session")
    expect(page.text()).toContain("Managed by the deployment environment")
    expect(page.text()).toContain("Disabled by the deployment")
    expect(page.text()).not.toContain("unsafe-server-response")
    expect(page.container.querySelector(settingsLabel)?.querySelector("button")).toBeNull()
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("an expired administrator cannot retain settings after a refused mutation", async () => {
    let signedIn = true
    await using page = await mountAccess(({ url }) => {
      if (url.pathname === "/auth/session") return signedIn ? operator() : anonymous()
      signedIn = false
      return failure(403)
    })
    await page.settings()
    await page.click("Set password")
    page.field("username").value = "reader"
    page.field("password").value = "a valid test password"
    await page.submit()
    expect(page.text()).toContain("Your session ended")
    expect(page.text()).not.toContain("unsafe-server-response")
    expect(page.container.querySelector(settingsLabel)).toBeNull()
    expect(page.requests.at(-1)?.url.pathname).toBe("/auth/session")
  })

  test("Google setup requires no deployment token, validates exact accounts and redirects after a private POST", async () => {
    let status = 400
    await using page = await mountAccess(({ url }) => url.pathname === "/auth/session" ? operator()
      : status === 200 ? Response.json({ ok: true }) : failure(status))
    await page.settings()
    await page.click("Set up Google")
    expect(page.container.querySelector<HTMLOutputElement>("#oauth-callback")?.value)
      .toBe(window.location.origin + "/auth/callback")
    const secret = page.field("clientSecret")
    expect(secret.type).toBe("password")
    expect(page.container.querySelector('[name="token"]')).toBeNull()
    page.field("clientId").value = "test-client"
    secret.value = "private-client-secret"
    page.field("allowedEmails").value = "*@example.com"
    await page.submit()
    expect(page.requests).toHaveLength(1)
    expect(page.text()).toContain("individual Google email addresses")
    page.field("allowedEmails").value = "Reader@example.com,\nsecond@example.com, reader@example.com"
    await page.submit()
    expect(page.text()).toContain("Check the Google client ID")
    expect(page.text()).not.toContain("unsafe-server-response")
    expect(page.redirects).toEqual([])
    const { url, init } = page.requests[1]!
    expect(url.href).toBe(window.location.origin + "/auth/setup")
    expect(init).toMatchObject({
      credentials: "same-origin", mode: "same-origin", method: "POST", redirect: "error", cache: "no-store",
      referrerPolicy: "origin", headers: sessionHeaders,
    })
    expect(JSON.parse(String(init.body))).toEqual({
      clientId: "test-client", clientSecret: "private-client-secret", allowedEmails: ["reader@example.com", "second@example.com"],
    })
    status = 200
    await page.submit()
    expect(page.redirects).toEqual(["/auth/login"])
    expect(secret.value).toBe("")
    expect(window.location.href).not.toContain("private-client-secret")
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("a delayed Google configuration response cannot navigate after signing out", async () => {
    const late = Promise.withResolvers<Response>()
    await using page = await mountAccess(({ url }) => {
      if (url.pathname === "/auth/session") return operator()
      return url.pathname === "/auth/setup" ? late.promise : noContent()
    })
    await page.settings()
    await page.click("Set up Google")
    page.field("clientId").value = "test-client"
    page.field("clientSecret").value = "secret"
    page.field("allowedEmails").value = "reader@example.com"
    await page.submit()
    await page.click("Sign out")
    expect(page.requests[1]?.init.signal?.aborted).toBe(true)
    late.resolve(Response.json({ ok: true }))
    await settle()
    expect(page.redirects).toEqual([])
    expect(page.field("token").value).toBe("")
  })

  test("Copy URI uses the full address and selects it for manual copy if the clipboard is blocked", async () => {
    await using page = await mountAccess(() => operator())
    await page.settings()
    await page.click("Set up Google")
    const callback = page.container.querySelector<HTMLOutputElement>("#oauth-callback")!
    const uri = window.location.origin + "/auth/callback"
    expect(callback.textContent).toBe(uri)
    const feedback = page.container.querySelector('.oauth-redirect [aria-live="polite"]')
    const write = navigator.clipboard.writeText
    let copied: string | undefined
    try {
      navigator.clipboard.writeText = async value => { copied = value }
      await page.click("Copy URI")
      expect(copied).toBe(uri)
      expect(feedback?.textContent).toContain("URI copied")
      navigator.clipboard.writeText = async () => { throw new Error("Clipboard unavailable") }
      await page.click("Copy URI")
      expect(document.activeElement).toBe(callback)
      expect(window.getSelection()?.toString()).toBe(uri)
      expect(feedback?.textContent).toContain("Copy it manually")
      expect(page.requests).toHaveLength(1)
    } finally {
      navigator.clipboard.writeText = write
    }
  })

  test("signing out closes the workspace and an earlier session response cannot restore it", async () => {
    const late = Promise.withResolvers<Response>()
    let checks = 0
    await using page = await mountAccess(({ url }) => {
      if (url.pathname === "/auth/logout") return new Response(null, { status: 204 })
      return ++checks === 1 ? active() : late.promise
    }, "?token=ignore-me")
    const socket = FakeSocket.made[0]!
    let closed = false
    socket.close = () => { closed = true }
    await act(async () => socket.open())
    expect(JSON.parse(socket.sent[0]!)).toMatchObject({ type: "auth", payload: { token: "short-lived-session" } })
    expect(socket.url).not.toContain("short-lived-session")
    expect(window.location.href).not.toContain("ignore-me")
    expect(page.container.innerHTML).not.toContain("short-lived-session")
    await page.click("settings")
    expect(page.text()).toContain("Google · reader@example.com")
    expect(page.container.querySelector(settingsLabel)).toBeNull()
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    expect(checks).toBe(2)
    await page.click("Sign out")
    expect(closed).toBe(true)
    expect(page.requests.at(-1)?.url.pathname).toBe("/auth/logout")
    expect(page.requests.at(-1)?.init).toMatchObject({ method: "POST", headers: sessionHeaders, body: "{}" })
    expect(page.requests[1]?.init.signal?.aborted).toBe(true)
    late.resolve(active())
    await settle()
    expect(page.text()).toContain("Sign in with Google")
    expect(page.text()).not.toContain("reader@example.com")
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("a failed logout leaves the workspace closed and retries only the original tab's session", async () => {
    let currentToken = "original-session"
    let attempts = 0
    await using page = await mountAccess(({ url }) => {
      if (url.pathname === "/auth/session") return active({ token: currentToken })
      if (++attempts === 1) return failure(503)
      if (attempts === 2) throw new Error("unsafe-network-error")
      return noContent()
    })
    await page.settings()
    await page.click("Sign out")
    expect(page.text()).toContain("Sign out interrupted")
    expect(page.text()).not.toContain("unsafe-server-response")
    expect(page.text()).not.toContain("reader@example.com")
    expect(page.container.innerHTML).not.toContain("original-session")
    expect(page.container.querySelector('[aria-label="sections"]')).toBeNull()
    currentToken = "replaced-by-another-tab"
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    await page.click("Retry sign out")
    expect(page.text()).toContain("Sign out interrupted")
    expect(page.text()).not.toContain("unsafe-network-error")
    await page.click("Retry sign out")
    expect(page.text()).toContain("Sign in with Google")
    expect(page.requests).toHaveLength(4)
    for (const { url, init } of page.requests.slice(1)) {
      expect(url.href).toBe(window.location.origin + "/auth/logout")
      expect(init).toMatchObject({
        method: "POST", body: "{}", headers: { "X-DUCC-Session": "original-session" },
      })
    }
    expect(page.field("token").value).toBe("")
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("a session revoked in another tab drops the old workspace on focus", async () => {
    let signedIn = true
    await using page = await mountAccess(() => signedIn ? active()
      : anonymous())
    const socket = FakeSocket.made[0]!
    await act(async () => socket.open())
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    await settle()
    expect(FakeSocket.made).toHaveLength(1)
    signedIn = false
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    await settle()
    expect(page.text()).toContain("Your session ended")
    expect(page.container.querySelector('[aria-label="sections"]')).toBeNull()
    expect(page.field("token").value).toBe("")
  })

  test("a policy close drops the socket and returns to a blank sign-in form", async () => {
    await using page = await mountAccess(() => active())
    const socket = FakeSocket.made[0]!
    await act(async () => socket.open())
    await act(async () => socket.onclose?.({ code: 1008, reason: "expired" }))
    await settle()
    expect(page.text()).toContain("Your session ended")
    expect(page.text()).toContain("Sign in with Google")
    expect(page.field("token").value).toBe("")
    expect(FakeSocket.made).toHaveLength(1)
  })
})

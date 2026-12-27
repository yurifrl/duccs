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
      const heading = page.container.querySelector(".channel-name")?.textContent?.trim()
      expect(heading).toBeTruthy()
      await page.click("Delete chat")
      expect(page.container.querySelector(".channel-name")?.textContent?.trim()).not.toBe(heading)
    } finally {
      window.confirm = confirm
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

test("a production address waits for an in-memory credential instead of opening sample data", async () => {
  const original = window.location.href
  const base = document.createElement("base")
  base.dataset.storage = "production"
  document.head.append(base)
  window.history.replaceState(null, "", "/")
  const page = await renderApp()
  try {
    expect(FakeSocket.made).toHaveLength(0)
    expect(page.text()).not.toContain("Sample data")
    const input = page.container.querySelector<HTMLInputElement>('input[type="password"]')!
    input.value = "deployment-credential"
    await act(async () => page.container.querySelector("form")!.requestSubmit())
    const socket = FakeSocket.made[0]!
    await act(async () => socket.open())
    expect(JSON.parse(socket.sent[0])).toMatchObject({ type: "auth", payload: { token: input.value } })
    expect(window.location.href).not.toContain(input.value)
    expect(socket.url).not.toContain(input.value)
  } finally {
    await page.close()
    base.remove()
    window.history.replaceState(null, "", original)
  }
})

describe("production Google access", () => {
  type RequestLog = { url: URL; init: RequestInit }

  async function mountAccess(
    mode: "setup" | "google",
    answer: (request: RequestLog) => Response | Promise<Response>,
    query = "",
  ) {
    const original = window.location.href
    const replace = window.location.replace
    const network = globalThis.fetch
    const base = document.createElement("base")
    base.dataset.storage = "production"
    base.dataset.auth = mode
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
    return {
      ...page, click, requests, redirects,
      async [Symbol.asyncDispose]() {
        await page.close()
        Reflect.set(globalThis, "fetch", network)
        window.location.replace = replace
        base.remove()
        window.history.replaceState(null, "", original)
      },
    }
  }

  const active = () => Response.json({
    mode: "google", authenticated: true, token: "short-lived-session", email: "reader@example.com",
  })

  test("setup verifies the callback and exact accounts before a private POST and redirect", async () => {
    let status = 403
    await using page = await mountAccess("setup", ({ url }) => url.pathname === "/auth/session"
      ? Response.json({ mode: "setup", authenticated: false })
      : Response.json(status === 200 ? { ok: true } : { error: "unsafe-server-response" }, { status }),
    "?token=temporary-code")
    expect(window.location.href).not.toContain("temporary-code")
    expect(page.container.querySelector<HTMLOutputElement>("#oauth-callback")?.value)
      .toBe(window.location.origin + "/auth/callback")
    const form = page.container.querySelector("form")!
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement
    const submit = async () => {
      await act(async () => form.requestSubmit())
      await settle()
    }
    expect(field("token").type).toBe("password")
    expect(field("token").value).toBe("temporary-code")
    expect(field("clientSecret").type).toBe("password")
    field("clientId").value = "test-client"
    field("clientSecret").value = "private-client-secret"
    field("allowedEmails").value = "*@example.com"
    await submit()
    expect(page.requests).toHaveLength(1)
    expect(page.text()).toContain("individual Google email addresses")
    field("allowedEmails").value = "Reader@example.com,\nsecond@example.com, reader@example.com"
    await submit()
    expect(page.text()).toContain("setup code was rejected")
    expect(page.text()).not.toContain("unsafe-server-response")
    expect(page.redirects).toEqual([])
    const { url, init } = page.requests[1]!
    expect(url.href).toBe(window.location.origin + "/auth/setup")
    expect(init).toMatchObject({
      credentials: "same-origin", mode: "same-origin", method: "POST", redirect: "error", cache: "no-store",
      referrerPolicy: "origin",
      headers: { "Content-Type": "application/json" },
    })
    expect(JSON.parse(String(init.body))).toEqual({
      token: "temporary-code", clientId: "test-client", clientSecret: "private-client-secret",
      allowedEmails: ["reader@example.com", "second@example.com"],
    })
    status = 200
    await submit()
    expect(page.redirects).toEqual(["/auth/login"])
    expect(field("token").value).toBe("")
    expect(field("clientSecret").value).toBe("")
    expect(window.location.href).not.toContain("private-client-secret")
    expect(FakeSocket.made).toHaveLength(0)
  })

  test("a public setup address discards URL credentials and uses the HTTPS origin for the callback", async () => {
    const original = window.location.href
    const browser = (window as unknown as { happyDOM: { setURL: (value: string) => void } }).happyDOM
    browser.setURL("https://duck.example.test/")
    try {
      await using page = await mountAccess("setup", () => Response.json({ mode: "setup", authenticated: false }),
        "?auth=failed&token=untrusted")
      expect(page.container.querySelector<HTMLOutputElement>("#oauth-callback")?.value)
        .toBe("https://duck.example.test/auth/callback")
      expect(page.container.querySelector<HTMLInputElement>('[name="token"]')?.value).toBe("")
      expect(page.text()).toContain("Google sign-in failed")
      expect(page.requests[0]?.url.href).toBe("https://duck.example.test/auth/session")
      expect(window.location.search).toBe("")
      expect(FakeSocket.made).toHaveLength(0)
    } finally {
      browser.setURL(original)
    }
  })

  test("Copy URI uses the full address and selects it for manual copy if the clipboard is blocked", async () => {
    await using page = await mountAccess("setup", () => Response.json({ mode: "setup", authenticated: false }),
      "?token=local-setup-code")
    const callback = page.container.querySelector<HTMLOutputElement>("#oauth-callback")!
    const uri = window.location.origin + "/auth/callback"
    expect(callback.textContent).toBe(uri)
    const feedback = page.container.querySelector('[aria-live="polite"]')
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

  test("a temporary session failure retries without falling back to a URL token or mock", async () => {
    let count = 0
    await using page = await mountAccess("google", () => ++count === 1
      ? new Response("unsafe-response", { status: 503 })
      : Response.json({ mode: "google", authenticated: false, error: "private-error" }),
    "?auth=failed&token=deployment-token")
    expect(page.text()).toContain("Can’t check your session")
    expect(page.text()).not.toContain("unsafe-response")
    await page.click("Retry")
    const signin = page.container.querySelector("a")!
    expect(signin.href).toBe(window.location.origin + "/auth/login")
    expect(signin.target).toBe("_top")
    expect(signin.textContent).toBe("Sign in with Google")
    expect(page.text()).toContain("Sign-in failed")
    expect(page.text()).not.toContain("private-error")
    expect(page.text()).not.toContain("Sample data")
    expect(page.container.querySelector("input")).toBeNull()
    expect(window.location.search).toBe("")
    expect(FakeSocket.made).toHaveLength(0)
    expect(page.requests.map(({ url }) => url.href)).toEqual(Array(2).fill(window.location.origin + "/auth/session"))
  })

  test("signing out closes the workspace and an earlier session response cannot restore it", async () => {
    const late = Promise.withResolvers<Response>()
    let checks = 0
    await using page = await mountAccess("google", ({ url }) => {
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
    expect(page.text()).toContain("reader@example.com")
    await act(async () => { window.dispatchEvent(new Event("focus")) })
    expect(checks).toBe(2)
    await page.click("Sign out")
    expect(closed).toBe(true)
    expect(page.requests.at(-1)?.url.pathname).toBe("/auth/logout")
    expect(page.requests.at(-1)?.init.method).toBe("POST")
    expect(page.requests[1]?.init.signal?.aborted).toBe(true)
    late.resolve(active())
    await settle()
    expect(page.text()).toContain("Sign in with Google")
    expect(page.text()).not.toContain("reader@example.com")
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("a failed logout leaves the workspace closed and can be retried", async () => {
    let attempts = 0
    await using page = await mountAccess("google", ({ url }) => {
      if (url.pathname === "/auth/session") return active()
      return ++attempts === 1
        ? new Response("unsafe-error", { status: 503 })
        : new Response(null, { status: 204 })
    })
    await page.click("settings")
    await page.click("Sign out")
    expect(page.text()).toContain("Sign out interrupted")
    expect(page.text()).not.toContain("unsafe-error")
    expect(page.text()).not.toContain("reader@example.com")
    expect(page.container.querySelector('[aria-label="sections"]')).toBeNull()
    await page.click("Retry sign out")
    expect(page.text()).toContain("Sign in with Google")
    expect(attempts).toBe(2)
    expect(FakeSocket.made).toHaveLength(1)
  })

  test("a session revoked in another tab drops the old workspace on focus", async () => {
    let signedIn = true
    await using page = await mountAccess("google", () => signedIn ? active()
      : Response.json({ mode: "google", authenticated: false }))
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
    expect(page.container.querySelector("input")).toBeNull()
  })

  test("a policy close requires a new Google sign-in with no shared-token fallback", async () => {
    await using page = await mountAccess("google", active)
    const socket = FakeSocket.made[0]!
    await act(async () => socket.open())
    await act(async () => socket.onclose?.({ code: 1008, reason: "expired" }))
    await settle()
    expect(page.text()).toContain("Your session ended")
    expect(page.text()).toContain("Sign in with Google")
    expect(page.container.querySelector("input")).toBeNull()
    expect(FakeSocket.made).toHaveLength(1)
  })
})

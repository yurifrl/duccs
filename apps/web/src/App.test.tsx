import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { WireFrameSchema } from "@duck/contracts"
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
async function mountApp(): Promise<Page> {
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
  const socket = FakeSocket.made[0]
  if (socket === undefined) throw new Error("the app opened no socket")
  return {
    socket,
    text: () => container.textContent ?? "",
    close: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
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

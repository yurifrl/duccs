import { describe, expect, test } from "bun:test"
import { EVENT_PAYLOAD_SCHEMAS, WIRE_VERSION, type WireEvent } from "@duck/contracts"

import { openLink, type LinkState, type SocketLike, type Timer } from "./socket"

/** The smallest socket the module talks to, driven by hand. */
class FakeSocket implements SocketLike {
  readonly sent: string[] = []
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((message: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.onclose?.()
  }

  open() {
    this.onopen?.()
  }

  deliver(frame: unknown) {
    this.onmessage?.({ data: typeof frame === "string" ? frame : JSON.stringify(frame) })
  }
}

function harness() {
  const sockets: FakeSocket[] = []
  const pending: Array<{ callback: () => void }> = []
  const timer: Timer = {
    after(_delayMs, callback) {
      const entry = { callback }
      pending.push(entry)
      return () => {
        pending.splice(pending.indexOf(entry), 1)
      }
    },
  }
  const events: WireEvent[] = []
  const states: LinkState[] = []
  const link = openLink({
    url: "ws://127.0.0.1:1/ws",
    token: "tok",
    onEvent: (event) => events.push(event),
    onState: (state) => states.push(state),
    timer,
    socket: () => {
      const socket = new FakeSocket()
      sockets.push(socket)
      return socket
    },
  })
  return { link, sockets, pending, events, states }
}
/** The one snapshot payload the contract accepts: a project, no documents, no registries. */
const SNAPSHOT = {
  v: WIRE_VERSION,
  type: "snapshot",
  payload: {
    project: { name: "rubber-duck", root: "/tmp/rubber-duck" },
    documents: [],
    views: [],
    capabilities: [],
    tabTypes: [],
    renderers: [],
    home: "/Users/you",
  },
} as const

describe("openLink", () => {
  test("the first frame carries the token, and a snapshot is delivered", () => {
    const { link, sockets, events } = harness()
    const socket = sockets[0]!
    socket.open()

    expect(JSON.parse(socket.sent[0]!)).toEqual({
      v: WIRE_VERSION,
      type: "auth",
      id: "auth",
      payload: { token: "tok" },
    })

    socket.deliver(SNAPSHOT)

    expect(events).toHaveLength(1)
    expect(events[0]?.type).toBe("snapshot")
    link.close()
  })

  test("a frame that is not a contract event is dropped", () => {
    const { link, sockets, events } = harness()
    const socket = sockets[0]!
    socket.open()

    socket.deliver("not json")
    socket.deliver({ v: WIRE_VERSION + 1, type: "patch", payload: { changes: [] } })
    socket.deliver({ v: WIRE_VERSION, type: "patch", payload: { changes: "nope" } })
    socket.deliver({ v: WIRE_VERSION, type: "nodoc", payload: {} })

    expect(events).toHaveLength(0)
    link.close()
  })

  test("a lost socket reconnects and re-reads a snapshot", () => {
    const { link, sockets, pending, events, states } = harness()
    sockets[0]!.open()
    sockets[0]!.deliver(SNAPSHOT)

    sockets[0]!.close()
    expect(states.at(-1)).toBe("offline")
    expect(pending).toHaveLength(1)

    pending[0]!.callback()
    expect(sockets).toHaveLength(2)
    sockets[1]!.open()

    expect(JSON.parse(sockets[1]!.sent[0]!).payload).toEqual({ token: "tok" })
    sockets[1]!.deliver(SNAPSHOT)
    expect(events).toHaveLength(2)
    link.close()
  })

  test("close stops the loop and sends nothing more", () => {
    const { link, sockets, pending } = harness()
    sockets[0]!.open()
    link.close()

    expect(pending).toHaveLength(0)
    expect(sockets).toHaveLength(1)
    void link.request("room.open", { roomId: "one-pass" })
    expect(sockets[0]!.sent).toHaveLength(1)
  })

  test("a reply settles the command that carried its id", async () => {
    const { link, sockets, pending } = harness()
    const socket = sockets[0]!
    socket.open()

    const waiting = link.request("files.search", { roomId: "one-pass", query: "ma" })
    const sent = JSON.parse(socket.sent.at(-1)!) as { id: string }
    socket.deliver({ v: WIRE_VERSION, type: "reply", id: sent.id, ok: true, payload: { matches: [] } })

    expect(await waiting).toEqual({ ok: true, payload: { matches: [] } })
    expect(pending).toHaveLength(0)
    link.close()
  })

  test("a command whose reply never comes keeps waiting, and nothing arms a deadline (F18)", async () => {
    const { link, sockets, pending } = harness()
    const socket = sockets[0]!
    socket.open()

    let settled: unknown = "still waiting"
    void link
      .request("files.search", { roomId: "one-pass", query: "ma" })
      .then((answer) => (settled = answer))

    // A deadline would be a timer on the link's own seam; with the socket open
    // the only thing that arms one is a lost connection, so nothing is pending.
    expect(pending).toHaveLength(0)
    await Promise.resolve()
    expect(settled).toBe("still waiting")

    link.close()
    expect(await link.request("files.search", { roomId: "one-pass", query: "ma" })).toMatchObject({
      ok: false,
      error: { code: "offline" },
    })
  })

  test("a live part with no slot is delivered, though the contract requires one (F15)", () => {
    const { link, sockets, events } = harness()
    const socket = sockets[0]!
    socket.open()

    const payload = {
      roomId: "room_1",
      duckId: "loop",
      turnId: "turn_1",
      part: { type: "text", text: "half written" },
    }
    socket.deliver({ v: WIRE_VERSION, type: "progress", id: "p1", payload })

    expect(EVENT_PAYLOAD_SCHEMAS.progress.safeParse(payload).success).toBe(false)
    expect(events).toHaveLength(1)
    expect(events[0]?.type).toBe("progress")
    expect((events[0]?.payload as { slot?: number }).slot).toBeUndefined()
    link.close()
  })

  test("a live part keyed by the duck's conversation id is re-mapped to room and duck (F15)", () => {
    const { link, sockets, events } = harness()
    const socket = sockets[0]!
    socket.open()

    socket.deliver({
      v: WIRE_VERSION,
      type: "progress",
      id: "p2",
      payload: {
        conversationId: "room_1#loop",
        slot: 0,
        part: { type: "text", text: "half written" },
      },
    })

    expect(events).toHaveLength(1)
    // The old shape is rebuilt from the conversation id alone, so whatever slot
    // the frame carried is dropped and the part appends.
    const delivered = events[0]?.payload as {
      roomId?: string
      duckId?: string
      turnId?: string
      slot?: number
    }
    expect(delivered.roomId).toBe("room_1")
    expect(delivered.duckId).toBe("loop")
    expect(delivered.turnId).toBe("room_1#loop")
    expect(delivered.slot).toBeUndefined()
    link.close()
  })
})

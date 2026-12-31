import { describe, expect, spyOn, test } from "bun:test"
import {
  WIRE_CLOSE_GOING_AWAY,
  WIRE_CLOSE_POLICY_VIOLATION,
  WIRE_CLOSE_PROTOCOL_ERROR,
  WIRE_VERSION,
  type WireEvent,
  type PrivateEvent,
} from "@duck/contracts"

import { applySnapshot, applyPatch, openLink, type LinkState, type SocketLike, type Timer } from "@duck/client"

/** The smallest socket the module talks to, driven by hand. */
class FakeSocket implements SocketLike {
  readonly sent: string[] = []
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((message: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number; reason?: string }) => void) | null = null
  onerror: (() => void) | null = null

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.closeAs(1006)
  }

  /** The socket ends with the code the peer gave it: 1006 when the connection just dropped. */
  closeAs(code: number, reason?: string) {
    if (this.closed) return
    this.closed = true
    this.onclose?.({ code, reason })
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
  const privateEvents: PrivateEvent[] = []
  const states: LinkState[] = []
  const link = openLink({
    url: "ws://127.0.0.1:1/ws",
    token: "tok",
    onEvent: (event) => events.push(event),
    onPrivate: (event) => privateEvents.push(event),
    onState: (state) => states.push(state),
    timer,
    socket: () => {
      const socket = new FakeSocket()
      sockets.push(socket)
      return socket
    },
  })
  return { link, sockets, pending, events, states, privateEvents }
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
  test("negotiated cancellation reaches the matching request and late replies stay retired", async () => {
    const { link, sockets, pending, events, privateEvents } = harness()
    const socket = sockets[0]!
    socket.open()
    socket.deliver({ ...SNAPSHOT, payload: { ...SNAPSHOT.payload, operations: true, cancellation: true } })
    const controller = new AbortController()
    const reading = link.invoke("coding.read", {}, controller.signal)
    const { id } = JSON.parse(socket.sent[1]!)
    controller.abort()
    expect(await reading).toMatchObject({ ok: false, error: { code: "cancelled" } })
    expect(JSON.parse(socket.sent[2]!)).toMatchObject({ type: "operation.cancel", payload: { id } })
    socket.deliver({ v: WIRE_VERSION, type: "reply", id, ok: true, payload: "late" })
    const payload: PrivateEvent = { type: "plugin.request", pluginId: "coding", payload: { marker: "private" } }
    socket.deliver({ v: WIRE_VERSION, type: "plugin.private", payload })
    expect(privateEvents).toEqual([payload])
    expect(events).toHaveLength(1)
    expect(pending).toHaveLength(0)
    link.close()
    socket.deliver({ v: WIRE_VERSION, type: "plugin.private", payload })
    expect(privateEvents).toHaveLength(1)
  })

  test("an older peer never receives an unsupported cancellation frame", async () => {
    const { link, sockets } = harness()
    const socket = sockets[0]!
    socket.open()
    socket.deliver(SNAPSHOT)
    const controller = new AbortController()
    const reading = link.invoke("example.read", {}, controller.signal)
    controller.abort()
    expect(await reading).toMatchObject({ ok: false, error: { code: "cancelled" } })
    expect(socket.sent).toHaveLength(2)
    link.close()
  })

  test("a core advertising operations receives the typed request in an invocation", async () => {
    const { link, sockets } = harness()
    const socket = sockets[0]!
    socket.open()
    socket.deliver({ ...SNAPSHOT, payload: { ...SNAPSHOT.payload, operations: true } })
    const result = link.request("room.list", {})
    const frame = JSON.parse(socket.sent[1]!)
    expect(frame).toMatchObject({
      type: "operation.invoke",
      payload: { id: "room.list", input: {} },
    })
    socket.deliver({ v: WIRE_VERSION, type: "reply", id: frame.id, ok: true, payload: { rooms: [] } })
    expect(await result).toEqual({ ok: true, payload: { rooms: [] } })
    link.close()
  })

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

  test("a refused handshake stops the loop and says so", async () => {
    const { link, sockets, pending, states } = harness()
    sockets[0]!.open()
    const waiting = link.request("settings.get", {})

    const warned = spyOn(console, "warn")
    try {
      sockets[0]!.closeAs(WIRE_CLOSE_POLICY_VIOLATION, "auth refused")

      // The core refused this client rather than lost it, so a retry would only be refused
      // again: the link stops, names the refusal, and leaves no command waiting (§11).
      expect(states.at(-1)).toBe("refused")
      expect(pending).toHaveLength(0)
      expect(await waiting).toMatchObject({ ok: false, error: { code: "offline" } })
      const said = warned.mock.calls.map((call) => call.join(" "))
      expect(said.filter((line) => line.includes("auth refused"))).toHaveLength(1)
    } finally {
      warned.mockRestore()
    }
    link.close()
  })

  test("any other close code is still a lost socket", () => {
    // The core closing its doors, or dropping a frame it could not answer, says nothing
    // about this client: the next attempt may get past it, so the link backs off and
    // connects again.
    for (const code of [WIRE_CLOSE_GOING_AWAY, WIRE_CLOSE_PROTOCOL_ERROR]) {
      const { link, sockets, pending, states } = harness()
      sockets[0]!.open()

      sockets[0]!.closeAs(code, "the core closed this socket")
      expect(states.at(-1)).toBe("offline")
      expect(pending).toHaveLength(1)

      pending[0]!.callback()
      expect(sockets).toHaveLength(2)
      link.close()
    }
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

    const waiting = link.request("files.complete", { prefix: "/w/ma" })
    const sent = JSON.parse(socket.sent.at(-1)!) as { id: string }
    const answer = { choices: [{ path: "/w/main.go", kind: "file" as const }] }
    socket.deliver({ v: WIRE_VERSION, type: "reply", id: sent.id, ok: true, payload: answer })

    expect(await waiting).toEqual({ ok: true, payload: answer })
    expect(pending).toHaveLength(0)
    link.close()
  })

  test("a command in flight fails as offline when the socket closes", async () => {
    const { link, sockets } = harness()
    sockets[0]!.open()

    const waiting = link.request("files.complete", { prefix: "/w/ma" })
    link.close()

    // Nothing may be left hanging when the one socket that could answer goes away.
    expect(await waiting).toMatchObject({ ok: false, error: { code: "offline" } })
  })

  test("a command nothing answers is given up on rather than waited on forever", async () => {
    const { link, sockets, pending } = harness()
    sockets[0]!.open()

    const waiting = link.request("settings.get", {})
    // Every command in flight carries a deadline, so a lost reply cannot strand the caller.
    expect(pending).toHaveLength(1)
    pending[0]!.callback()

    expect(await waiting).toMatchObject({ ok: false, error: { code: "timeout" } })
    link.close()
  })

  test("a live part reaches the listener at the slot the frame names", () => {
    const { link, sockets, events } = harness()
    const socket = sockets[0]!
    socket.open()

    const payload = {
      roomId: "room_1",
      duckId: "loop",
      turnId: "turn_1",
      slot: 2,
      part: { type: "text", text: "half written" },
    }
    socket.deliver({ v: WIRE_VERSION, type: "progress", id: "p1", payload })

    // The part is passed through as the core wrote it: same room, same slot, same
    // part — the client places it, and never recolours what it read.
    const delivered = events[0]?.payload as { roomId?: string; slot?: number; part?: unknown }
    expect(events).toHaveLength(1)
    expect(events[0]?.type).toBe("progress")
    expect(delivered.roomId).toBe("room_1")
    expect(delivered.slot).toBe(2)
    expect(delivered.part).toEqual({ type: "text", text: "half written" })
    link.close()
  })

  test("a progress payload the contract would not carry is dropped", () => {
    const { link, sockets, events } = harness()
    const socket = sockets[0]!
    socket.open()

    // The older shape, keyed by the duck's conversation instead of by room and duck.
    socket.deliver({
      v: WIRE_VERSION,
      type: "progress",
      id: "p1",
      payload: { conversationId: "room_1#loop", part: { type: "text", text: "half written" } },
    })
    // The contract names the slot a part will keep; a frame that names none is not one.
    socket.deliver({
      v: WIRE_VERSION,
      type: "progress",
      id: "p2",
      payload: {
        roomId: "room_1",
        duckId: "loop",
        turnId: "turn_1",
        part: { type: "text", text: "half written" },
      },
    })

    expect(events).toHaveLength(0)
    link.close()
  })

  test("a frame the contract will not read is named in the log, once per kind", () => {
    const { link, sockets } = harness()
    const socket = sockets[0]!
    socket.open()

    const warned = spyOn(console, "warn")
    try {
      // Nothing on screen shows a dropped frame, so the log is the one place a broken
      // producer can be found. The type names it; the payload it carried does not reach
      // the log, which is what keeps a malformed frame from being printed in full (§11).
      const bad = { v: WIRE_VERSION, type: "patch", payload: { changes: "nope" } }
      socket.deliver(bad)
      socket.deliver(bad)

      expect(warned).toHaveBeenCalledTimes(1)
      const said = warned.mock.calls.map((call) => call.join(" "))
      expect(said.every((line) => line.includes("patch"))).toBe(true)
      expect(said.some((line) => line.includes("nope"))).toBe(false)
    } finally {
      warned.mockRestore()
      link.close()
    }
  })

  test("a producer that streams frames the contract refuses is named once per kind", () => {
    const { link, sockets } = harness()
    const socket = sockets[0]!
    socket.open()

    const warned = spyOn(console, "warn")
    try {
      // One frame per part is what a running turn sends, so the same refusal arrives with
      // every part of it: the log names the kind once instead of once per part (§11).
      const badProgress = {
        v: WIRE_VERSION,
        type: "progress",
        payload: {
          roomId: "room_1",
          duckId: "loop",
          turnId: "turn_1",
          part: { type: "text", text: "half written" },
        },
      }
      for (let part = 0; part < 50; part += 1) socket.deliver(badProgress)
      // A second kind is a second line: it is another producer that has to be found.
      socket.deliver({ v: WIRE_VERSION, type: "patch", payload: { changes: "nope" } })

      expect(warned).toHaveBeenCalledTimes(2)
      const said = warned.mock.calls.map((call) => call.join(" "))
      expect(said.filter((line) => line.includes('"progress"'))).toHaveLength(1)
      expect(said.filter((line) => line.includes('"patch"'))).toHaveLength(1)
    } finally {
      warned.mockRestore()
      link.close()
    }
  })
})

test("registration updates reach both windows and survive a stale snapshot", () => {
  const first = { generation: 1, views: [], capabilities: [], tabTypes: [], renderers: [] }
  const ready = { ...first, generation: 2, views: [{ pluginId: "tools", path: "main.js", tabTypes: [] }] }
  const held = applySnapshot({ ...first, documents: [], home: "/test" })
  const other = applySnapshot({ ...first, documents: [] })
  const changed = applyPatch(held, [], ready)
  expect(changed.documents).toBe(held.documents)
  expect(changed.header.views).toEqual(ready.views)
  expect(changed.header.home).toBe("/test")
  expect(other.header.views).toEqual([])
  expect(applyPatch(other, [], ready).header.views).toEqual(ready.views)
  expect(applyPatch(changed, [], first)).toBe(changed)
  expect(applySnapshot({ ...first, documents: [], roomId: "x" }, changed).header).toBe(changed.header)
  expect(applySnapshot({ ...first, documents: [] }, changed).header).toBe(changed.header)
})

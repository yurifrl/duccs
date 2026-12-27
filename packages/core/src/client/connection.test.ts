import { afterEach, describe, expect, test } from "bun:test"

import { z } from "zod"
import { operations, type DocumentEnvelope, WIRE_CLOSE_PROTOCOL_ERROR } from "@duck/contracts"

import { quietLogger, testSocket, waitFor } from "../testing"
import { CommandRefusedError, createCommandTable } from "./commands"
import { type ClientHub, createClientHub } from "./connection"

const TOKEN = "minted-at-launch"
/** The home folder the snapshot names; nothing in this test reads it. */
const HOME = "/home/test"

let hubs: ClientHub[] = []

afterEach(() => {
  for (const hub of hubs) hub.closeAll(1001, "test over")
  hubs = []
})

function hubWith(
  snapshot: DocumentEnvelope[] = [],
  mcpToken?: string,
  commands = createCommandTable(),
  limits?: { perConnection: number; process: number },
): ClientHub {
  const hub = createClientHub({
    token: TOKEN,
    mcpToken,
    log: quietLogger(),
    snapshot: async (roomId) => ({
      documents:
        roomId === undefined ? snapshot : snapshot.filter((document) => document.id === roomId),
      views: [],
      capabilities: [],
      tabTypes: [],
      renderers: [],
      home: HOME,
    }),
    commands,
    limits,
  })
  hubs.push(hub)
  return hub
}

function authFrame(token = TOKEN): string {
  return JSON.stringify({ v: 1, type: "auth", payload: { token } })
}

describe("client connection", () => {
  test("a private sender needs the app socket, app origin and web authentication", async () => {
    const commands = createCommandTable()
    const ids: string[] = []
    commands.define("test.authorize", {
      ...operations["room.list"], browserOnly: true, expose: ["web"], output: z.null(),
    }, (_, { sender }) => {
      ids.push(sender!.id)
      sender!.send({ type: "plugin.request", pluginId: "test", payload: { key: "private" } })
      return null
    })
    const hub = hubWith([], undefined, commands)
    const clients = [undefined, { transport: "pipe", token: TOKEN }, { transport: "web", appOrigin: false },
      { transport: "web", appOrigin: true }, { transport: "web", appOrigin: true }] as const
    const sockets = clients.map((source) => {
      const socket = testSocket()
      const peer = hub.attach(socket, source)
      peer.receive(authFrame())
      peer.receive(JSON.stringify({ v: 1, type: "test.authorize", id: "open", payload: { sender: "forged" } }))
      return socket
    })
    await waitFor(() => sockets.every((socket) => socket.frames.some((f) => f.type === "reply")), "all replies")
    expect(new Set(ids).size).toBe(2)
    for (const socket of sockets.slice(0, 3)) {
      expect(socket.frames[1]).toMatchObject({ ok: false, error: { code: "forbidden" } })
      expect(JSON.stringify(socket.frames)).not.toContain("private")
    }
    for (const socket of sockets.slice(3)) {
      expect(socket.frames).toHaveLength(3)
      expect(socket.frames[1]).toMatchObject({ type: "plugin.private", payload: { pluginId: "test" } })
    }
  })

  test("a control frame can finish an in-flight post at both capacity limits", async () => {
    const commands = createCommandTable()
    const gate = Promise.withResolvers<void>()
    commands.on("message.post", async () => { await gate.promise; return null })
    commands.define("test.answer", {
      ...operations["room.list"], execution: "control", browserOnly: true, output: z.null(),
    }, () => { gate.resolve(); return null })
    const hub = hubWith([], undefined, commands, { perConnection: 1, process: 1 })
    const socket = testSocket()
    const peer = hub.attach(socket, { transport: "web", appOrigin: true })
    peer.receive(authFrame())
    peer.receive(JSON.stringify({ v: 1, type: "message.post", id: "post", payload: { roomId: "r", text: "q" } }))
    peer.receive(JSON.stringify({ v: 1, type: "room.list", id: "full", payload: {} }))
    peer.receive(JSON.stringify({ v: 1, type: "operation.invoke", id: "answer", payload: { id: "test.answer", input: {} } }))
    await waitFor(() => socket.frames.length === 4, "control and post")
    expect(socket.frames).toContainEqual(expect.objectContaining({ id: "post", ok: true }))
    expect(socket.frames).toContainEqual(expect.objectContaining({ id: "answer", ok: true }))
    expect(socket.frames).toContainEqual(expect.objectContaining({ id: "full", ok: false }))
  })

  test("independent jobs run together and cancellation targets only one socket request", async () => {
    const commands = createCommandTable()
    const signals: AbortSignal[] = []
    commands.define("test.read", {
      ...operations["room.list"], execution: "parallel", browserOnly: true, output: z.null(),
    }, async (_, { signal }) => {
      signals.push(signal!)
      await new Promise((resolve) => signal!.addEventListener("abort", resolve, { once: true }))
      return null
    })
    const hub = hubWith([], undefined, commands)
    const peer = hub.attach(testSocket(), { transport: "web", appOrigin: true })
    peer.receive(authFrame())
    for (const id of ["a", "b"]) peer.receive(JSON.stringify({ v: 1, type: "test.read", id, payload: {} }))
    await waitFor(() => signals.length === 2, "independent reads")
    peer.receive(JSON.stringify({ v: 1, type: "operation.cancel", payload: { id: "a" } }))
    await waitFor(() => signals[0]!.aborted, "cancel one")
    expect(signals[1]!.aborted).toBe(false)
    peer.closed()
    expect(signals[1]!.aborted).toBe(true)
    await commands.idle()
  })

  test("each document has a single writer while unrelated frames still run", async () => {
    const commands = createCommandTable()
    const gate = Promise.withResolvers<void>()
    const ran: string[] = []
    commands.define("test.edit", {
      ...operations["room.list"], input: z.object({ file: z.string() }), execution: { key: "file" }, output: z.null(),
    }, async ({ file }) => { ran.push(file); if (file === "a") await gate.promise; return null })
    const hub = hubWith([], undefined, commands)
    const peer = hub.attach(testSocket())
    peer.receive(authFrame())
    for (const [id, file] of ["a", "a", "b"].entries()) {
      peer.receive(JSON.stringify({ v: 1, type: "test.edit", id: String(id), payload: { file } }))
    }
    await waitFor(() => ran.length === 2, "other document")
    expect(ran).toEqual(["a", "b"])
    gate.resolve()
    await waitFor(() => ran.length === 3, "same document")
    expect(ran).toEqual(["a", "b", "a"])
  })

  test("the terminal requires a pipe, has no browser identity and cannot opt in to plugin operations", async () => {
    const commands = createCommandTable()
    commands.on("room.list", (_, client) => {
      expect(client.sender).toBeUndefined()
      return { rooms: [] }
    })
    commands.define("plugin.read", operations["room.list"], () => ({ rooms: [] }))
    const hub = hubWith([], undefined, commands)
    const auth = JSON.stringify({ v: 1, type: "auth", id: "auth", payload: { token: TOKEN, surface: "tui", features: true } })
    const browser = testSocket()
    hub.attach(browser, { transport: "web", appOrigin: true }).receive(auth)
    const pipe = testSocket()
    const session = hub.attach(pipe, { transport: "pipe", token: TOKEN })
    session.receive(auth)
    await waitFor(() => session.authed && browser.closes.length === 1, "pipe handshake")
    expect(browser.frames).toEqual([])
    hub.publish([{ kind: "settings", id: "settings", version: 1, body: {} }])
    for (const type of ["room.list", "room.open", "plugin.read"]) {
      session.receive(JSON.stringify({ v: 1, id: type, type, payload: {} }))
    }
    await waitFor(() => pipe.frames.length === 4, "read and refusals")
    expect(pipe.frames).toMatchObject([
      { id: "auth", ok: true, payload: { operations: true, cancellation: true } }, { id: "room.list", ok: true },
      { id: "room.open", ok: false, error: { code: "refused" } },
      { id: "plugin.read", ok: false, error: { code: "refused" } },
    ])
  })

  test("an MCP credential cannot open a UI session or receive the document stream", async () => {
    const hub = hubWith([], "limited")
    const denied = testSocket()
    hub.attach(denied).receive(authFrame("limited"))
    await waitFor(() => denied.closes.length === 1, "the denied handshake")
    expect(denied.frames).toEqual([])

    const socket = testSocket()
    const link = hub.attach(socket)
    link.receive(JSON.stringify({ v: 1, type: "auth", id: "auth", payload: { token: "limited", surface: "mcp" } }))
    await waitFor(() => link.authed, "the restricted handshake")
    hub.publish([{ kind: "settings", id: "settings", version: 1, body: {} }])
    hub.turn({ roomId: "r", duckId: "d", turnId: "t", state: "started" })
    link.receive(JSON.stringify({ v: 1, type: "settings.get", id: "test", payload: {} }))
    await waitFor(() => socket.frames.some((frame) => frame.type === "reply" && "id" in frame && frame.id === "test"), "the refusal")
    expect(socket.frames).toMatchObject([
      { type: "reply", id: "auth", ok: true },
      { type: "reply", id: "test", ok: false, error: { code: "refused" } },
    ])
  })

  test("a wrong token is refused and nothing is sent", async () => {
    const socket = testSocket()
    hubWith().attach(socket).receive(authFrame("not-the-token"))

    await waitFor(() => socket.closes.length === 1, "the socket to close")

    expect(socket.frames).toEqual([])
    expect(socket.closes[0]?.code).toBe(1008)
    expect(socket.closes[0]?.reason).toBe("auth refused")
  })

  test("a right token gets a snapshot first, then a patch per commit", async () => {
    const document: DocumentEnvelope = {
      kind: "duck-spec",
      id: "duck-1",
      version: 1,
      body: { name: "Ada" },
    }
    const socket = testSocket()
    const hub = hubWith([document])
    hub.attach(socket).receive(authFrame())

    await waitFor(() => socket.frames.length === 1, "the snapshot")
    expect(socket.frames[0]?.type).toBe("snapshot")
    expect(socket.frames[0]?.payload).toEqual({
      documents: [document],
      views: [],
      capabilities: [],
      tabTypes: [],
      renderers: [],
      home: HOME,
    })

    hub.publish([{ ...document, version: 2 }])

    await waitFor(() => socket.frames.length === 2, "the patch")
    expect(socket.frames[1]?.type).toBe("patch")
    expect(socket.frames[1]?.payload).toEqual({ changes: [{ ...document, version: 2 }] })
  })

  test("retired documents reach connected clients", async () => {
    const socket = testSocket()
    const hub = hubWith([])
    hub.attach(socket).receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")
    hub.publish([], [{ kind: "room", id: "gone" }])
    await waitFor(() => socket.frames.length === 2, "the retirement")
    expect(socket.frames[1]?.payload).toEqual({ changes: [], retires: [{ kind: "room", id: "gone" }] })
  })

  test("a command with an id is answered with its handler's value", async () => {
    const commands = createCommandTable()
    commands.on("room.open", async () => null)
    const hub = createClientHub({
      token: TOKEN,
      log: quietLogger(),
      snapshot: async () => ({
        documents: [],
        views: [],
        capabilities: [],
        tabTypes: [],
        renderers: [],
        home: HOME,
      }),
      commands,
    })
    hubs.push(hub)
    const socket = testSocket()
    const client = hub.attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(
      JSON.stringify({ v: 1, id: "req-1", type: "room.open", payload: { roomId: "room-1" } }),
    )

    await waitFor(() => socket.frames.length === 2, "the reply")
    expect(socket.frames[1]).toEqual({
      v: 1,
      type: "reply",
      id: "req-1",
      ok: true,
      payload: null,
    })
  })

  test("a command a person answers holds its reply without holding the frames after it",
    async () => {
    const picked = Promise.withResolvers<{ paths: string[] }>()
    const commands = createCommandTable()
    commands.on("files.pick", () => picked.promise)
    commands.on("watch.get", async () => ({ roomId: "room-1", entries: [] }))
    const hub = createClientHub({
      token: TOKEN,
      log: quietLogger(),
      snapshot: async () => ({
        documents: [],
        views: [],
        capabilities: [],
        tabTypes: [],
        renderers: [],
        home: HOME,
      }),
      commands,
    })
    hubs.push(hub)
    const socket = testSocket()
    const client = hub.attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    // The dialog stays open while the person browses; everything the page asks next still runs.
    client.receive(
      JSON.stringify({ v: 1, id: "pick", type: "files.pick", payload: { roomId: "room-1" } }),
    )
    client.receive(
      JSON.stringify({ v: 1, id: "get", type: "watch.get", payload: { roomId: "room-1" } }),
    )

    await waitFor(() => socket.frames.length === 2, "the watch list while the dialog is open")
    expect(socket.frames[1]).toEqual({
      v: 1,
      type: "reply",
      id: "get",
      ok: true,
      payload: { roomId: "room-1", entries: [] },
    })

    picked.resolve({ paths: ["/work/b.md"] })
    await waitFor(() => socket.frames.length === 3, "the dialog's own reply")
    expect(socket.frames[2]).toEqual({
      v: 1,
      type: "reply",
      id: "pick",
      ok: true,
      payload: { paths: ["/work/b.md"] },
    })
  })

  test("a command that refuses its payload replies with the line it gave (§11)", async () => {
    const commands = createCommandTable()
    commands.on("watch.set", async () => {
      throw new CommandRefusedError('give the full path: "src/a.ts" is not absolute')
    })
    const hub = createClientHub({
      token: TOKEN,
      log: quietLogger(),
      snapshot: async () => ({
        documents: [],
        views: [],
        capabilities: [],
        tabTypes: [],
        renderers: [],
        home: HOME,
      }),
      commands,
    })
    hubs.push(hub)
    const socket = testSocket()
    const client = hub.attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(
      JSON.stringify({
        v: 1,
        id: "req-watch",
        type: "watch.set",
        payload: { roomId: "room-1", paths: ["src/a.ts"] },
      }),
    )

    await waitFor(() => socket.frames.length === 2, "the reply")
    expect(socket.frames[1]).toEqual({
      v: 1,
      type: "reply",
      id: "req-watch",
      ok: false,
      error: { code: "refused", message: 'give the full path: "src/a.ts" is not absolute' },
    })
    expect(socket.closes).toEqual([])
  })

  test("a command nobody handles is answered with an error, not a closed socket", async () => {
    const socket = testSocket()
    const client = hubWith().attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(
      JSON.stringify({ v: 1, id: "req-2", type: "market.install", payload: { source: "x" } }),
    )

    await waitFor(() => socket.frames.length === 2, "the reply")
    expect(socket.frames[1]).toMatchObject({ type: "reply", id: "req-2", ok: false })
    expect(socket.closes).toEqual([])
  })

  test("an unknown command from an authenticated client is answered, not closed", async () => {
    const socket = testSocket()
    const client = hubWith().attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(JSON.stringify({ v: 1, id: "req-3", type: "market.nope", payload: {} }))

    await waitFor(() => socket.frames.length === 2, "the reply")
    expect(socket.frames[1]).toMatchObject({ type: "reply", id: "req-3", ok: false })
    expect(socket.closes).toEqual([])
  })

  test("a payload the contract will not carry is answered with its line, not a closed socket", async () => {
    const socket = testSocket()
    const client = hubWith().attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(JSON.stringify({ v: 1, id: "req-4", type: "room.open", payload: {} }))

    await waitFor(() => socket.frames.length === 2, "the reply")
    const reply = socket.frames[1] as { ok: boolean; error?: { code: string; message: string } }
    expect(reply.ok).toBe(false)
    expect(reply.error?.message).toStartWith("bad room.open payload")
    expect(socket.closes).toEqual([])
  })

  test("a frame after auth with nothing to answer closes with the protocol code", async () => {
    const socket = testSocket()
    const client = hubWith().attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive("not json")

    await waitFor(() => socket.closes.length === 1, "the socket to close")
    expect(socket.closes[0]?.code).toBe(WIRE_CLOSE_PROTOCOL_ERROR)
    expect(socket.frames).toHaveLength(1)
  })

  test("a first frame that is not auth is refused before any command runs", async () => {
    const socket = testSocket()
    hubWith()
      .attach(socket)
      .receive(JSON.stringify({ v: 1, type: "room.open", payload: { roomId: "r" } }))

    await waitFor(() => socket.closes.length === 1, "the socket to close")

    expect(socket.frames).toEqual([])
    expect(socket.closes[0]?.reason).toBe("the first frame must be auth")
  })
})

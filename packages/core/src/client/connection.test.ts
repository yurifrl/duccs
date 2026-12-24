import { afterEach, describe, expect, test } from "bun:test"

import { type DocumentEnvelope, WIRE_CLOSE_PROTOCOL_ERROR } from "@duck/contracts"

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

function hubWith(snapshot: DocumentEnvelope[] = [], mcpToken?: string): ClientHub {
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
    commands: createCommandTable(),
  })
  hubs.push(hub)
  return hub
}

function authFrame(token = TOKEN): string {
  return JSON.stringify({ v: 1, type: "auth", payload: { token } })
}

describe("client connection", () => {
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

import { afterEach, describe, expect, test } from "bun:test"

import type { DocumentEnvelope, Project } from "@duck/contracts"

import { quietLogger, testSocket, waitFor } from "../testing"
import { createCommandTable } from "./commands"
import { createClientHub, type ClientHub } from "./connection"

const TOKEN = "minted-at-launch"
const PROJECT: Project = { name: "rubber-duck", root: "/tmp/rubber-duck" }

let hubs: ClientHub[] = []

afterEach(() => {
  for (const hub of hubs) hub.closeAll(1001, "test over")
  hubs = []
})

function hubWith(snapshot: DocumentEnvelope[] = []): ClientHub {
  const hub = createClientHub({
    token: TOKEN,
    log: quietLogger(),
    project: PROJECT,
    snapshot: async (roomId) => ({
      documents:
        roomId === undefined ? snapshot : snapshot.filter((document) => document.id === roomId),
      views: [],
      capabilities: [],
      tabTypes: [],
      renderers: [],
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
      project: PROJECT,
      documents: [document],
      views: [],
      capabilities: [],
      tabTypes: [],
      renderers: [],
    })

    hub.publish([{ ...document, version: 2 }])

    await waitFor(() => socket.frames.length === 2, "the patch")
    expect(socket.frames[1]?.type).toBe("patch")
    expect(socket.frames[1]?.payload).toEqual({ changes: [{ ...document, version: 2 }] })
  })

  test("a command with an id is answered with its handler's value", async () => {
    const commands = createCommandTable()
    commands.on("room.open", async (payload) => ({ opened: payload.roomId }))
    const hub = createClientHub({
      token: TOKEN,
      log: quietLogger(),
      project: PROJECT,
      snapshot: async () => ({ documents: [], views: [], capabilities: [], tabTypes: [], renderers: [] }),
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
      payload: { opened: "room-1" },
    })
  })

  test("a command nobody handles is answered with an error, not a closed socket", async () => {
    const socket = testSocket()
    const client = hubWith().attach(socket)
    client.receive(authFrame())
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(JSON.stringify({ v: 1, id: "req-2", type: "install", payload: { source: "x", kind: "duck" } }))

    await waitFor(() => socket.frames.length === 2, "the reply")
    expect(socket.frames[1]).toMatchObject({ type: "reply", id: "req-2", ok: false })
    expect(socket.closes).toEqual([])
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

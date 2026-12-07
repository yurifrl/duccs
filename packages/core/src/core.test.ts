import { join } from "node:path"

import { COMMAND_NAMES, type Message, type Settings } from "@duck/contracts"
import { afterEach, describe, expect, test } from "bun:test"

import {
  fakePages,
  quietLogger,
  duckSpec,
  scriptedEngine,
  tempProject,
  testHost,
  testSocket,
  waitFor,
  type ScriptedEngine,
  type TempProject,
} from "./testing"
import { createCore } from "./core"
import { conversationFor } from "./ducks/resolve"
import { resolvePaths } from "./storage/paths"
import { StorageLockError } from "./storage/lock"

/** What a command handler is handed; these tests ask the table directly. */
const STUB_CLIENT = { id: "test", send: () => {}, snapshot: async () => {} }

const folders: TempProject[] = []
const cores: { close: () => void }[] = []

afterEach(() => {
  for (const core of cores) core.close()
  cores.length = 0
  folders.pop()?.done()
})

function project(): TempProject {
  const folder = tempProject()
  folders.push(folder)
  return folder
}

interface CoreForOptions {
  /** A scripted engine the test keeps, so it can park a call or fail a commit. */
  engine?: ScriptedEngine
  /** Turns on the repo's own plugins, for a turn that needs a capability. */
  bundled?: boolean
}

/** The settings a test runs with: one default model, so a model duck resolves (§3, §11). */
const SETTINGS: Settings = {
  providers: [{ id: "faux", hasKey: false }],
  defaultModel: { provider: "faux", model: "faux-1" },
  capabilityDefaults: {},
  mcp: { servers: {} },
  saveFolders: {},
}

async function coreFor(folder: TempProject, options: CoreForOptions = {}) {
  const paths = resolvePaths(folder.root)
  const host = testHost()
  const core = await createCore({
    storage: { host },
    engine: options.engine ?? scriptedEngine(),
    paths,
    project: { name: "rubber-duck", root: paths.root },
    token: "minted-at-launch",
    pages: fakePages(),
    settings: SETTINGS,
    appVersion: "0.0.0",
    ...(options.bundled === true
      ? { bundledPluginsDir: join(import.meta.dir, "..", "..", "..", "plugins") }
      : {}),
    log: quietLogger(),
  })
  cores.push(core)
  return core
}

describe("core", () => {
  test("a second core on the same project folder is refused", async () => {
    const folder = project()
    await coreFor(folder)

    await expect(coreFor(folder)).rejects.toThrow(StorageLockError)
  })

  test("a right token gets a snapshot, then a patch for each commit", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))

    await waitFor(() => socket.frames.length === 1, "the snapshot")
    expect(socket.frames[0]?.type).toBe("snapshot")
    expect(socket.frames[0]?.payload).toMatchObject({
      project: { name: "rubber-duck" },
      documents: [],
    })

    const room = await core.rooms.create({ name: "the room" })

    await waitFor(() => socket.frames.length === 2, "the patch")
    const patch = socket.frames[1]
    expect(patch?.type).toBe("patch")
    const changes = (patch?.payload as { changes: { kind: string; id: string }[] }).changes
    expect(changes).toContainEqual(expect.objectContaining({ kind: "room", id: room.id }))
  })

  test("a command answers by id and each change reaches the client as a patch", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const room = await core.rooms.create({ name: "the room" })
    await core.rooms.createTab({ roomId: room.id, type: "markdown", title: "notes" })
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(
      JSON.stringify({
        v: 1,
        id: "req_1",
        type: "message.post",
        payload: { roomId: room.id, text: "hello" },
      }),
    )

    await waitFor(() => socket.frames.some((frame) => frame.type === "reply"), "the reply")
    const reply = socket.frames.find((frame) => frame.type === "reply")
    expect(reply).toMatchObject({ id: "req_1", ok: true, payload: null })

    const posted = socket.frames.find(
      (frame) =>
        frame.type === "patch" &&
        (frame.payload as { changes: { kind: string }[] }).changes.some(
          (change) => change.kind === "room-log-segment",
        ),
    )
    expect(posted).toBeDefined()
    const unread = (
      posted?.payload as { changes: { kind: string; id: string }[] }
    ).changes.filter((change) => change.kind === "unread")
    expect(unread).toEqual([])
  })

  test("duck.save writes a new versioned spec and patches it to the client", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    const spec = duckSpec({ id: "duck_1", name: "Ada" })
    client.receive(
      JSON.stringify({ v: 1, id: "req_2", type: "duck.save", payload: { duckId: spec.id, spec } }),
    )

    await waitFor(() => socket.frames.some((frame) => frame.type === "reply"), "the reply")
    const patch = socket.frames.find(
      (frame) =>
        frame.type === "patch" &&
        (frame.payload as { changes: { kind: string; id: string }[] }).changes.some(
          (change) => change.kind === "duck-spec" && change.id === spec.id,
        ),
    )
    expect(patch).toBeDefined()
    expect(await core.registry.version(spec.id, 1)).toMatchObject({ id: spec.id, name: "Ada" })
  })

  test("closing the core releases the folder for the next one", async () => {
    const folder = project()
    const first = await coreFor(folder)
    first.close()
    cores.length = 0

    const second = await coreFor(folder)
    expect(second.paths.root).toBe(first.paths.root)
  })

  test("every command in the wire contract has a handler, and auth is the connection's", async () => {
    const core = await coreFor(project())

    const missing = COMMAND_NAMES.filter((name) => name !== "auth").filter(
      (name) => !core.commands.has(name),
    )
    expect(missing).toEqual([])
    expect(core.commands.has("auth")).toBe(false)
  })

  test("a command this build names but cannot serve answers with its own code", async () => {
    const core = await coreFor(project())
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(
JSON.stringify({
        v: 1,
        id: "req_i",
        type: "market.install",
        payload: { source: "nowhere" },
      }),
    )

    await waitFor(() => socket.frames.some((frame) => frame.type === "reply"), "the reply")
    expect(socket.frames.find((frame) => frame.type === "reply")).toMatchObject({
      id: "req_i",
      ok: false,
      error: { code: "unavailable" },
    })
  })

  test("a room created by command gains one tab per tab type its ducks name", async () => {
    const core = await coreFor(project())
    const spec = duckSpec({ id: "watcher", tabs: { types: ["files"], max: 1 } })
    await core.registry.save(spec)

    const answer = await core.commands.handle(
      "room.create",
      { name: "the room", duckIds: [spec.id] },
      STUB_CLIENT,
    )

    expect(answer.handled).toBe(true)
    const [room] = await core.rooms.list()
    const tabs = await core.rooms.tabs(room!.id)
    expect(tabs).toMatchObject([{ type: "files", duckId: spec.id }])
  })

  test("the watch list is a room-watch document, and lists() reads it back", async () => {
    const core = await coreFor(project())
    const room = await core.rooms.create({ name: "the room" })
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    await core.commands.handle("watch.set", { roomId: room.id, paths: ["src/**"] }, STUB_CLIENT)

    expect(await core.watch.lists()).toMatchObject([
      { roomId: room.id, watch: { roomId: room.id, paths: ["src/**"] } },
    ])
    const patch = socket.frames.find(
      (frame) =>
        frame.type === "patch" &&
        (frame.payload as { changes: { kind: string }[] }).changes.some(
          (change) => change.kind === "room-watch",
        ),
    )
    expect(patch).toBeDefined()
  })

  test("a model duck's turn answers the call it parked, and the room gets its part", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine, bundled: true })
    await core.load()

    const spec = await core.registry.save(
      duckSpec({
        id: "loop",
        name: "Loop Duck",
        driver: "model",
        capabilities: [{ id: "blocks", config: {} }],
      }),
    )
    const room = await core.rooms.create({ name: "Hall", duckIds: [spec.spec.id] })
    const conversation = conversationFor(room.id, spec.spec.id)
    engine.say(conversation, "Quack, look at the loop.")
    engine.park({
      conversationId: conversation,
      callId: "call_1",
      name: "post_block",
      args: { block: { type: "text", text: "you return inside the loop?" } },
    })

    await core.wake({
      kind: "call",
      id: "wake_1",
      roomId: room.id,
      duckId: spec.spec.id,
      input: "why does returning inside the loop matter?",
    })

    expect(engine.turns).toHaveLength(1)
    const messages: Message[] = await core.roomLog.messages(room.id)
    const answered = messages.find((message) => message.author === spec.spec.id)
    expect(answered?.parts).toEqual([
      { type: "text", text: "Quack, look at the loop." },
      { type: "text", text: "you return inside the loop?" },
    ])
  })

  test("a turn announces itself before it produces anything, and settles after", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    const spec = await core.registry.save(duckSpec({ id: "loop", name: "Loop Duck" }))
    const room = await core.rooms.create({ name: "Hall", duckIds: [spec.spec.id] })
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    await core.wake({
      kind: "call",
      id: "wake_1",
      roomId: room.id,
      duckId: spec.spec.id,
      input: "say something",
    })

    const edges = socket.frames.filter((frame) => frame.type === "turn")
    const started = edges.findIndex(
      (frame) => (frame.payload as { state: string }).state === "started",
    )
    const firstPart = socket.frames.findIndex(
      (frame) =>
        frame.type === "patch" &&
        (frame.payload as { changes: { kind: string }[] }).changes.some(
          (change) => change.kind === "room-log-segment",
        ),
    )
    expect(started).toBeGreaterThanOrEqual(0)
    expect(firstPart).toBeGreaterThan(started)
    expect(edges.at(-1)?.payload).toMatchObject({
      roomId: room.id,
      duckId: spec.spec.id,
      state: "settled",
      outcome: { status: "ok" },
    })
  })
})

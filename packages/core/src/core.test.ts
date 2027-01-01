import { afterEach, describe, expect, test } from "bun:test"
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import {
  FILES_TAB_TYPE,
  CORE_COMMAND_NAMES,
  EVENT_PAYLOAD_SCHEMAS,
  type EventName,
  type EventPayloads,
  CHAT_MARK,
  type HostDatabase,
  type DebugSnapshot,
  DEFAULT_PARALLEL_TURNS_PER_ROOM,
  operations,
  type Message,
  MAX_PICTURE_BYTES,
  type Provider,
  type ProviderSource,
  type Room,
  memorySecrets,
  roomKindOf,
  SYSTEM_AUTHOR,
  SILENT_REPLY,
  type SecretStore,
  type Settings,
  type Workspace,
  WORKSPACE_LIBRARY,
} from "@duck/contracts"
import { readVersion } from "@duck/contracts/version"
import { roomRules } from "@duck/contracts/watch-paths"
import { CommandRefusedError } from "./client/commands"
import { createCore } from "./core"
import { REPLY_RULES } from "./ducks/prompt"
import { conversationFor } from "./ducks/resolve"
import { createLogger, type Logger } from "./log"
import { segmentDocumentId, unreadDocumentId } from "./rooms/log"
import { openDocumentStore } from "./storage/documents"
import { StorageLockError } from "./storage/lock"
import { resolvePaths } from "./storage/paths"
import {
  duckSpec,
  engineSource,
  fakePages,
  pictureBytes,
  quietLogger,
  type ScriptedEngine,
  scriptedEngine,
  type TempProject,
  tempProject,
  testHost,
  testSocket,
  type TestSocket,
  waitFor,
} from "./testing"

/** What a command handler is handed; these tests ask the table directly. */
const STUB_CLIENT = { id: "test", send: () => {}, snapshot: async () => {} }

/** An event frame's payload, validated against the contract the core and the client share (§11). */
function payloadOf<T extends EventName>(
  frame: { type: string; payload?: unknown } | undefined,
  type: T,
): EventPayloads[T] {
  expect(frame?.type).toBe(type)
  return EVENT_PAYLOAD_SCHEMAS[type].parse(frame?.payload)
}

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

/** The kinds of change every patch frame carried, in send order; a frame that is not a patch contributes none. */
function changeKinds(frames: readonly { type: string; payload?: unknown }[]): string[] {
  const kinds: string[] = []
  for (const frame of frames) {
    if (frame.type !== "patch") continue
    const payload = frame.payload
    if (typeof payload !== "object" || payload === null) continue
    if (!("changes" in payload) || !Array.isArray(payload.changes)) continue
    for (const change of payload.changes) {
      if (typeof change !== "object" || change === null) continue
      if ("kind" in change && typeof change.kind === "string") kinds.push(change.kind)
    }
  }
  return kinds
}

interface CoreForOptions {
  /** A scripted engine the test keeps, so it can park a call or fail a commit. */
  engine?: ScriptedEngine
  /** Turns on the repo's own plugins, for a turn that needs a capability. */
  bundled?: boolean
  /** Sources the composition root would build, which the core seeds before any plugin loads. */
  providers?: readonly ProviderSource[]
  /** Where a saved key goes; a test watches what the core does with one (§11). */
  secrets?: SecretStore
  /** The core's log, for a test that reads back every line it wrote (§2). */
  log?: Logger
  /** The database a test keeps, so a second core opens what the first one left (§12). */
  host?: HostDatabase
}

/** The version this checkout calls its own (§2): the bundled plugins name a range of it. */
const BUILD_VERSION = readVersion(join(import.meta.dir, "..", "..", ".."))

/** The settings a test runs with: one default model, so a model duck resolves (§3, §11). */
const SETTINGS: Settings = {
  providers: {},
  defaultModel: { provider: "faux", model: "faux-1" },
  capabilityDefaults: {},
  mcp: { servers: {} },
  saveFolders: {},
  definitionFolders: [],
  customAgents: [],
  localDetection: true,
}

/** One provider source, as a plugin registers one: a provider and the driver a turn on it runs (§3). */
function providerSource(): ProviderSource {
  return {
    id: "test-source",
    async list() {
      return [
        {
          id: "claude",
          name: "Claude",
          driver: "claude-agent",
          status: { state: "connected", line: "signed in" },
          models: [{ id: "claude-sonnet-5", name: "Claude Sonnet" }],
        },
      ]
    },
  }
}

async function coreFor(folder: TempProject, options: CoreForOptions = {}) {
  // The data folder is a subfolder, as it is for a real install: a watch list inside the
  // project is then a watch list outside the app's own folder, which no list may name (§12).
  const paths = resolvePaths(join(folder.root, ".data"))
  const host = options.host ?? testHost()
  const core = await createCore({
    storage: { host },
    engine: options.engine ?? scriptedEngine(),
    paths,
    token: "minted-at-launch",
    pages: fakePages(),
    settings: SETTINGS,
    providers: options.providers ?? [engineSource(["faux"])],
    appVersion: BUILD_VERSION,
    secrets: options.secrets ?? memorySecrets(),
    ...(options.bundled === true
      ? { bundledPluginsDir: join(import.meta.dir, "..", "..", "..", "plugins") }
      : {}),
    log: options.log ?? quietLogger(),
  })
  cores.push(core)
  return core
}

/** Every file under a folder, so a test can read the whole data folder for a string (§11). */
function filesUnder(root: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(root)) {
    const path = join(root, entry)
    if (statSync(path).isDirectory()) found.push(...filesUnder(path))
    else found.push(path)
  }
  return found
}

describe("core", () => {
  test("automatic suggestions re-check consent, remain tool-free and cannot displace manual questions", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await Promise.all([core.registry.save(duckSpec({ id: "a" })), core.registry.save(duckSpec({ id: "blind", blind: true }))])
    const { id: roomId } = await core.rooms.create({ name: "suggestions", duckIds: ["a", "blind"] })
    const privateEngine = scriptedEngine()
    privateEngine.say(conversationFor(roomId, "a"), "public suggestion")
    const order: string[] = []
    const gate = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    const submit = engine.submit.bind(engine)
    engine.submit = async (...args) => {
      if (args[0] === conversationFor(roomId, "a")) {
        order.push("manual")
        started.resolve()
        await gate.promise
      }
      await submit(...args)
    }
    const configure = privateEngine.configure.bind(privateEngine)
    privateEngine.configure = async (id, config) => {
      expect(config.tools).toEqual([])
      order.push("suggestion")
      await configure(id, config)
    }
    engine.transient = async () => Object.assign(privateEngine, { async close() {} })
    const send = (text: string) => core.commands.handle("message.post", {
      roomId, text, refs: [{ kind: "duck", id: "a" }], sendId: crypto.randomUUID(), logEpoch: 0,
    }, STUB_CLIENT)
    const controller = new AbortController()
    const checked = Promise.withResolvers<void>()
    let released = 0
    let checks = 0
    const evidence = {
      signal: controller.signal,
      async authorize() { checks++; checked.resolve() },
      async instruction() { return { text: "private evidence" } },
      release() { released++ },
    }
    const offer = (cause: string, duckId = "a") => core.services.turns.suggest!({
      eventId: crypto.randomUUID(), roomId, cause, duckId, logEpoch: 0, protectedTurn: evidence,
    })
    expect(await offer("missing", "other")).toBe("revoked")
    expect(await offer("blind", "blind")).toBe("revoked")
    expect(checks).toBe(0)
    await send("first")
    await started.promise
    const pending = offer("first cause")
    await checked.promise
    expect(await offer("different cause")).toBe("busy")
    await send("second")
    gate.resolve()
    expect(await pending).toBe("replied")
    await core.idle()
    expect(order).toEqual(["manual", "manual", "suggestion"])
    expect(checks).toBeGreaterThan(4)
    // Half a suggestion nobody asked for is not published.
    privateEngine.cutOff(conversationFor(roomId, "a"), "half a suggestion")
    expect(await offer("cut short")).toBe("failed")
    controller.abort()
    expect(await offer("cancelled")).toBe("revoked")
    expect(released).toBe(6)
    expect(privateEngine.turns[0]?.input).toContain("private evidence")
    const messages = await core.roomLog.messages(roomId)
    expect(JSON.stringify(messages)).not.toContain("private evidence")
    expect(messages.at(-1)?.parts).toEqual([{ type: "text", text: "public suggestion" }])
  })

  test("a committed post returns before the model, survives retry and keeps the thread for every answer", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "a" }))
    const { id: roomId } = await core.rooms.create({ name: "discussion", duckIds: ["a"] })
    const root = await core.roomLog.append({ roomId, author: "you", parts: [{ type: "text", text: "root" }] })
    const gate = Promise.withResolvers<void>()
    const submit = engine.submit.bind(engine)
    engine.submit = async (...args) => { await gate.promise; await submit(...args) }
    const sources: string[] = []
    core.hooks.register({
      hook: "duck.wake",
      handler: ({ event, input }) => { sources.push(event.id); return { input: "replaced " + input } },
    }, "replace")
    const send = (text: string, sendId: string) =>
      core.commands.handle("message.post", { roomId, threadRoot: root.id, text, sendId, logEpoch: 0 }, STUB_CLIENT)
    const id = crypto.randomUUID()
    const first = await send("A", id)
    expect(first.payload).toMatchObject({ logEpoch: 0, messageId: expect.any(String) })
    expect((await send("A", id)).payload).toEqual(first.payload)
    await send("B", crypto.randomUUID())
    await send("C", crypto.randomUUID())
    const pending = (await core.roomLog.messages(roomId)).slice(1)
    expect(pending).toHaveLength(3)
    expect(pending.every((m) => m.deliveries?.[0]?.status === "pending")).toBe(true)
    gate.resolve()
    await core.idle()
    const messages = await core.roomLog.messages(roomId)
    expect(messages.slice(1).every((m) => m.threadRoot === root.id)).toBe(true)
    expect(engine.turns.map(({ input }) => input)).toEqual(["replaced A", "replaced B", "replaced C"])
    expect(sources).toEqual(pending.map((m) => m.id))
    for (let i = 1; i <= 3; i++) {
      expect(messages[i]?.deliveries).toEqual([{ duckId: "a", status: "replied", replyId: messages[i + 3]?.id }])
    }
  })

  test("a blind duck named in a message is given that message as its turn", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "listener", name: "Listener", blind: true }))
    const { id: roomId } = await core.rooms.create({ name: "named", duckIds: ["listener"] })
    await core.commands.handle("message.post", { roomId, text: "@Listener why?" }, STUB_CLIENT)
    await core.idle()
    expect(engine.turns.map(({ input }) => input)).toEqual(["@Listener why?"])
  })

  test("a blind duck is given every message of its direct message, one a restart found waiting too", async () => {
    const engine = scriptedEngine()
    const host = testHost()
    const folder = project()
    const first = await coreFor(folder, { engine, host })
    await first.registry.save(duckSpec({ id: "listener", name: "Listener", blind: true }))
    const { id: roomId } = await first.rooms.openDirect({ duckId: "listener", name: "Listener" })
    await first.commands.handle("message.post", { roomId, text: "why?" }, STUB_CLIENT)
    await first.idle()

    const waiting = await first.roomLog.append({ roomId, author: "you", parts: [{ type: "text", text: "and now?" }] })
    await first.deliveries.enqueue({
      roomId, duckId: "listener", event: { kind: "message", id: waiting.id },
      cause: "person", why: "waiting", lane: "manual", resumable: true, queue: "queued",
    })
    first.close()
    const second = await coreFor(folder, { engine, host })
    await second.load()
    await second.idle()

    expect(engine.turns.map(({ input }) => input)).toEqual(["why?", "and now?"])
  })

  test("a turn and prompt.resolve tell a duck the same reply rules, those of the room's kind", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "a" }))
    const channel = await core.rooms.create({ name: "hall", duckIds: ["a"] })
    const direct = await core.rooms.openDirect({ duckId: "a", name: "A" })
    const resolve = async (roomId?: string) =>
      (await core.commands.handle("prompt.resolve", { duckId: "a", roomId }, STUB_CLIENT)).payload as { system: string }

    for (const room of [channel, direct]) {
      await core.commands.handle("message.post", { roomId: room.id, text: "hello" }, STUB_CLIENT)
      await core.idle()
      const turn = engine.configs.findLast(({ conversation }) => conversation === conversationFor(room.id, "a"))
      const { system } = await resolve(room.id)
      expect(turn?.config.system).toBe(system)
      expect(system).toContain(REPLY_RULES[roomKindOf(room)])
    }
    // With no room in view, the prompt shown is the one a channel gives.
    expect((await resolve()).system).toContain(REPLY_RULES.channel)
  })

  test("blind wake replacements and quoted fan-out both preserve the generic instruction", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "speaker", wakesDucks: true }))
    await core.registry.save(duckSpec({ id: "listener", blind: true, wakesOnDucks: true }))
    const { id: roomId } = await core.rooms.create({ name: "blind", duckIds: ["speaker", "listener"] })
    core.hooks.register({
      hook: "duck.wake", handler: ({ spec }) => spec.blind ? { input: "quoted material" } : undefined,
    }, "rewriter")
    engine.say(conversationFor(roomId, "speaker"), "quoted speech")
    await core.commands.handle("message.post", { roomId, text: "question" }, STUB_CLIENT)
    await core.idle()
    const heard = engine.turns.find(({ conversation }) => conversation.endsWith("#listener"))
    expect(heard?.input).toBe("Something happened in this room that matches your routines.")
  })

  test("a blind duck woken again by another duck is not told the message a second time", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "speaker", wakesDucks: true }))
    await core.registry.save(duckSpec({ id: "listener", blind: true, wakesOnDucks: true }))
    const { id: roomId } = await core.rooms.create({ name: "twice", duckIds: ["speaker", "listener"] })
    core.hooks.register({
      hook: "duck.wake", handler: ({ spec, input }) => spec.blind ? { input: "rewritten: " + input } : undefined,
    }, "rewriter")
    engine.say(conversationFor(roomId, "speaker"), "quoted speech")
    await core.commands.handle("message.post", { roomId, text: "@listener why?" }, STUB_CLIENT)
    await core.idle()
    const heard = engine.turns.filter(({ conversation }) => conversation.endsWith("#listener"))
    // Named: the message, as the hook left it. Woken by the speaker's reply: only that something happened.
    expect(heard.map(({ input }) => input).sort()).toEqual([
      "Something happened in this room that matches your routines.",
      "rewritten: @listener why?",
    ])
  })

  test("a saved file revoked while a question waits stays out of its input and provider retry", async () => {
    const engine = scriptedEngine()
    const folder = project()
    const core = await coreFor(folder, { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "a" }))
    const { id: roomId } = await core.rooms.create({ name: "grants", duckIds: ["a"] })
    const call = async (name: string, data: object) =>
      (await core.commands.handle(name, { roomId, ...data }, STUB_CLIENT)).payload
    const { id } = await call("workspace.open", { path: folder.root }) as Workspace
    const path = join(folder.root, "main.c")
    writeFileSync(path, "remembered")
    await call("workspace.change", { id, kind: "watch", path, enabled: true })
    const grant = (context: boolean) => call("workspace.change", {
      id, kind: "grant", grant: { duckId: "a", access: "read", context, wake: false },
    })
    await grant(true)
    await core.watch.saveState(roomId, { files: [{ path, size: 10, hash: "h", content: "remembered" }] })

    const gate = Promise.withResolvers<void>()
    const submit = engine.submit.bind(engine)
    engine.submit = async (...args) => {
      await submit(...args)
      if (engine.turns.length === 1) await gate.promise
    }
    const live = engine.reader.live.bind(engine.reader)
    engine.reader.live = async (cid) => ({
      ...await live(cid),
      ...(engine.turns.length === 1 ? { failure: { reason: "model_error", detail: "503: try again" } } : {}),
    })
    for (const text of ["A", "B"]) await call("message.post", { text, sendId: crypto.randomUUID(), logEpoch: 0 })
    await waitFor(() => engine.turns.length === 1, "initial submission")
    expect(engine.turns[0]?.input).toContain("remembered")
    await grant(false)
    gate.resolve()
    await core.idle()
    expect(engine.turns.slice(1).map(({ input }) => input)).toEqual(["A", "B"])
  })

  test("a turn cut off at the output limit is reported, whether or not it had written anything", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "a", name: "Ada" }))
    const { id: roomId } = await core.rooms.create({ name: "long", duckIds: ["a"] })
    const post = async (text: string, delivery: { sendId?: string; logEpoch?: number } = {}) => {
      await core.commands.handle("message.post", { roomId, text, ...delivery }, STUB_CLIENT)
      await core.idle()
      return core.roomLog.messages(roomId)
    }
    const reason = "The model reached its output limit before it finished."

    // Nothing written: the channel is told, or the message that asked is marked failed.
    engine.cutOff(conversationFor(roomId, "a"), "")
    const told = (await post("write a page")).at(-1)
    expect([told?.author, told?.parts]).toEqual([
      SYSTEM_AUTHOR,
      [{ type: "data-warning", data: { level: "warn", title: "Ada could not answer", text: reason } }],
    ])
    engine.cutOff(conversationFor(roomId, "a"), "")
    const asked = (await post("write it", { sendId: crypto.randomUUID(), logEpoch: 0 })).at(-1)
    expect([asked?.author, asked?.deliveries?.[0]?.status]).toEqual(["you", "failed"])

    // Half an answer is posted, and says it is half.
    engine.cutOff(conversationFor(roomId, "a"), "half a sent")
    const half = (await post("and again")).at(-1)
    expect(half?.author).toBe("a")
    expect(half?.parts).toEqual([
      { type: "text", text: "half a sent" },
      { type: "data-warning", data: { level: "warn", title: "Reply cut off", text: reason } },
    ])
  })

  test("a failed turn with no message to mark is told in the channel", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "speaker", wakesDucks: true }))
    await core.registry.save(duckSpec({ id: "listener", name: "Ada", wakesOnDucks: true }))
    const { id: roomId } = await core.rooms.create({ name: "failing", duckIds: ["speaker", "listener"] })
    const submit = engine.submit.bind(engine)
    engine.submit = async (...args) => {
      if (args[0] === conversationFor(roomId, "listener")) throw new Error("The harness gave up.")
      await submit(...args)
    }
    engine.say(conversationFor(roomId, "speaker"), "your turn")
    await core.commands.handle("message.post", { roomId, text: "go", sendId: crypto.randomUUID(), logEpoch: 0 }, STUB_CLIENT)
    await core.idle()
    const messages = await core.roomLog.messages(roomId)
    // The person's message carries the turn it asked for; the hand-off has no message to carry its failure.
    expect(messages[0]?.deliveries?.find(({ duckId }) => duckId === "listener")?.status).toBe("failed")
    expect(messages.filter(({ author }) => author === SYSTEM_AUTHOR).map(({ parts }) => parts)).toEqual([
      [{ type: "data-warning", data: { level: "warn", title: "Ada could not answer", text: "The harness gave up." } }],
    ])
  })

  test("protected text reaches only a disposable engine and its capture releases on all public outcomes", async () => {
    const engine = scriptedEngine()
    const marker = "private_" + crypto.randomUUID()
    const observer: unknown[] = []
    const core = await coreFor(project(), { engine, log: createLogger({ sink: (line) => observer.push(line) }) })
    await core.load()
    await Promise.all(["a", "b"].map((id) => core.registry.save(duckSpec({ id }))))
    const { id: roomId } = await core.rooms.create({ name: "capture", duckIds: ["a", "b"] })
    const transient = scriptedEngine()
    let closed = 0
    engine.transient = async () => Object.assign(transient, { async close() { closed++ } })
    transient.say(conversationFor(roomId, "a"), "published")
    const controller = new AbortController()
    const releases: string[] = []
    const client = {
      ...STUB_CLIENT,
      sender: { id: "window", transport: "web" as const, signal: controller.signal, send() {} },
    }
    core.services.messageContext!.register({
      async reserve() {
        return {
          bind(id) { expect(id).toStartWith("msg_") },
          turn: (id) => id === "a" ? {
            signal: controller.signal,
            async authorize(spec) { expect(spec.id).toBe("a") },
            async instruction() { return { text: marker } },
            release() { releases.push("turn") },
          } : undefined,
          release() { releases.push("reservation") },
        }
      },
    })
    core.hooks.register({ hook: "duck.wake", handler(input) { observer.push(input); return { input: "public" } } }, "audit")
    const payload = { roomId, text: "question", sendId: crypto.randomUUID(), logEpoch: 0, contextId: "ctx" }
    const first = await core.commands.handle("message.post", { ...payload, ticket: marker }, client)
    await core.idle()
    expect((await core.commands.handle("message.post", payload, STUB_CLIENT)).payload).toEqual(first.payload)
    expect(transient.turns).toHaveLength(1)
    expect(transient.turns[0]?.input).toContain(marker)
    expect(engine.turns).toHaveLength(1)
    expect(closed).toBe(1)
    expect(releases).toEqual(["turn", "reservation"])
    const messages = await core.roomLog.messages(roomId)
    const published = messages.find((msg) => msg.author === "a")
    expect(published?.parts).toEqual([{ type: "text", text: "published" }])
    expect(published?.turn).toBeUndefined()
    const steps = await core.commands.handle("message.steps", { roomId, messageId: published!.id }, STUB_CLIENT)
    const debug = await core.commands.handle("debug.snapshot", {}, STUB_CLIENT)
    expect(steps.payload).toEqual({ steps: [] })
    expect(JSON.stringify([observer, messages, debug, engine.turns, [...engine.stored.values()]])).not.toContain(marker)

    // A cut-off answer someone is waiting for keeps what was written, and says so.
    transient.cutOff(conversationFor(roomId, "a"), "half a sent")
    await core.commands.handle("message.post", { ...payload, sendId: crypto.randomUUID(), ticket: marker }, client)
    await core.idle()
    const half = (await core.roomLog.messages(roomId)).findLast((msg) => msg.author === "a")
    expect(half?.parts).toEqual([
      { type: "text", text: "half a sent" },
      { type: "data-warning", data: { level: "warn", title: "Reply cut off", text: "The model reached its output limit before it finished." } },
    ])
  })

  test("a second core on the same data folder is refused", async () => {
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
    expect(socket.frames[0]?.payload).toMatchObject({ documents: [] })

    const room = await core.rooms.create({ name: "the room" })

    await waitFor(() => socket.frames.length === 2, "the patch")
    const patch = socket.frames[1]
    expect(patch?.type).toBe("patch")
    const changes = (patch?.payload as { changes: { kind: string; id: string }[] }).changes
    expect(changes).toContainEqual(expect.objectContaining({ kind: "room", id: room.id }))
  })

  test("a connection that opens a room is handed that room's documents, and its writes arrive", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const room = await core.rooms.create({ name: "the room" })
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    client.receive(
      JSON.stringify({ v: 1, id: "open_1", type: "room.open", payload: { roomId: room.id } }),
    )
    await waitFor(
      () => socket.frames.filter((frame) => frame.type === "snapshot").length === 2,
      "the room's snapshot",
    )

    const opened = socket.frames.filter((frame) => frame.type === "snapshot")[1]
    const documents = payloadOf(opened, "snapshot").documents
    expect(documents).toContainEqual(expect.objectContaining({ kind: "room", id: room.id }))

    client.receive(
      JSON.stringify({
        v: 1,
        id: "post_1",
        type: "message.post",
        payload: { roomId: room.id, text: "hello" },
      }),
    )
    await waitFor(
      () =>
        socket.frames.some(
          (frame) =>
            frame.type === "patch" &&
            payloadOf(frame, "patch").changes.some((change) => change.kind === "room-log-segment"),
        ),
      "the room's patch",
    )
  })

  test("a command answers by id and each change reaches the client as a patch", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const room = await core.rooms.create({ name: "the room" })
    await core.rooms.createTab({
      roomId: room.id,
      duckId: "note-keeper",
      type: "markdown",
      title: "notes",
    })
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
    const unread = (posted?.payload as { changes: { kind: string; id: string }[] }).changes.filter(
      (change) => change.kind === "unread",
    )
    expect(unread).toEqual([])
  })

  test("a connection is handed patches for the room it opened, and no other room's", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const roomA = await core.rooms.create({ name: "room A" })
    const roomB = await core.rooms.create({ name: "room B" })

    const socketA = testSocket()
    const socketB = testSocket()
    const clientA = core.clients.attach(socketA)
    const clientB = core.clients.attach(socketB)

    /** How many snapshots a socket has been handed: one on auth, one per `room.open`. */
    const snapshots = (socket: TestSocket): number =>
      socket.frames.filter((frame) => frame.type === "snapshot").length
    /** True when a patch from `from` on carried a change of this kind. */
    const patched = (socket: TestSocket, from: number, kind: string): boolean =>
      socket.frames
        .slice(from)
        .some(
          (frame) =>
            frame.type === "patch" &&
            payloadOf(frame, "patch").changes.some((change) => change.kind === kind),
        )
    const open = (client: typeof clientA, roomId: string): void => {
      client.receive(JSON.stringify({ v: 1, type: "room.open", payload: { roomId } }))
    }
    const say = (roomId: string, text: string) =>
      core.roomLog.append({ roomId, author: "you", parts: [{ type: "text", text }] })

    for (const client of [clientA, clientB]) {
      client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    }
    await waitFor(() => snapshots(socketA) === 1 && snapshots(socketB) === 1, "both snapshots")
    open(clientA, roomA.id)
    open(clientB, roomB.id)
    await waitFor(() => snapshots(socketA) === 2 && snapshots(socketB) === 2, "both room snapshots")

    // Room A's own tab is what only a connection looking at room A takes.
    const own = { a: socketA.frames.length, b: socketB.frames.length }
    await core.rooms.createTab({
      roomId: roomA.id,
      duckId: "note-keeper",
      type: "markdown",
      title: "notes",
    })
    await waitFor(() => patched(socketA, own.a, "tab"), "room A's tab")
    expect(patched(socketB, own.b, "tab")).toBe(false)

    /*
     * Another room's messages never travel: the sidebar reads the index, which carries the room's
     * count and its last line, and the segments stay with the room that is open (§11, §12).
     */
    const listed = { a: socketA.frames.length, b: socketB.frames.length }
    await say(roomA.id, "for the sidebar")
    await waitFor(() => patched(socketB, listed.b, "room-log-index"), "room A's index on B")
    expect(patched(socketB, listed.b, "room-log-segment")).toBe(false)
    expect(patched(socketA, listed.a, "room-log-segment")).toBe(true)

    // A document that names no room is every client's, whoever's room it wrote in.
    const shared = { a: socketA.frames.length, b: socketB.frames.length }
    await core.registry.save(duckSpec({ id: "shared", name: "Shared Duck" }))
    await waitFor(() => patched(socketB, shared.b, "duck-spec"), "the shared duck")
    expect(patched(socketA, shared.a, "duck-spec")).toBe(true)

    // Opening room A is what makes A's next tab this connection's business.
    open(clientB, roomA.id)
    await waitFor(() => snapshots(socketB) === 3, "room A's snapshot on B")
    const switched = socketB.frames.length
    await core.rooms.createTab({
      roomId: roomA.id,
      duckId: "note-keeper",
      type: "html",
      title: "the page",
    })
    await waitFor(() => patched(socketB, switched, "tab"), "room A's tab on B")

    /*
     * A document that names no room is the library's, not a room's: a skill or a plugin installed
     * while a room is open reaches every connection, as it did before rooms scoped the stream
     * (§9, §11).
     */
    const library = { a: socketA.frames.length, b: socketB.frames.length }
    await core.documents.write([
      { kind: "duck-memory", id: "memory-beside-skill", body: { duckId: "shared", entries: [] } },
      {
        kind: "skill",
        id: "skill/beside",
        body: { name: "beside", description: "", path: "/skills/beside", installedAt: 0 },
      },
    ])
    await waitFor(() => patched(socketA, library.a, "skill"), "the skill on A")
    await waitFor(() => patched(socketB, library.b, "skill"), "the skill on B")
    expect(patched(socketA, library.a, "duck-memory")).toBe(true)
    expect(patched(socketB, library.b, "duck-memory")).toBe(true)
  })

  test("another room's sidebar line arrives as a summary of its log, not its messages", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const roomA = await core.rooms.create({ name: "room A" })
    const roomB = await core.rooms.create({ name: "room B" })

    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")
    client.receive(JSON.stringify({ v: 1, type: "room.open", payload: { roomId: roomA.id } }))
    await waitFor(
      () => socket.frames.filter((frame) => frame.type === "snapshot").length === 2,
      "room A's snapshot",
    )

    /** The newest body one socket's patches from `from` on carried, of a kind, for one room. */
    const carried = (from: number, kind: string, roomId: string): unknown => {
      let body: unknown
      for (const frame of socket.frames.slice(from)) {
        if (frame.type !== "patch") continue
        for (const change of payloadOf(frame, "patch").changes) {
          if (change.kind !== kind) continue
          const named = change.body as { roomId?: unknown } | undefined
          if (named?.roomId !== roomId) continue
          body = change.body
        }
      }
      return body
    }
    /** What the sidebar reads for a room it has not opened: the count, and the last line. */
    const line = (from: number, roomId: string) => {
      const index = carried(from, "room-log-index", roomId) as
        | { segments: { count: number }[]; last?: unknown }
        | undefined
      if (index === undefined) return undefined
      return {
        count: index.segments.reduce((sum, header) => sum + header.count, 0),
        last: index.last,
      }
    }
    const lastOf = (from: number, roomId: string) =>
      line(from, roomId)?.last as { at: number; preview?: string; messageId?: string } | undefined

    const from = socket.frames.length
    const posted = await core.roomLog.append({
      roomId: roomB.id,
      author: "you",
      parts: [{ type: "text", text: "the line B shows" }],
    })
    await waitFor(() => line(from, roomB.id) !== undefined, "room B's index")
    expect(line(from, roomB.id)).toEqual({
      count: 1,
      last: { at: posted.at, preview: "the line B shows", messageId: posted.id },
    })
    expect(carried(from, "room-log-segment", roomB.id)).toBeUndefined()

    // A running card raises the time the room is unread against, and leaves the line alone.
    const card = await core.roomLog.append({
      roomId: roomB.id,
      author: "system",
      parts: [{ type: "text", text: "reading the code" }],
    })
    await waitFor(() => lastOf(from, roomB.id)?.at === card.at, "the card's time")
    expect(line(from, roomB.id)).toEqual({
      count: 2,
      last: { at: card.at, preview: "the line B shows", messageId: posted.id },
    })

    // Editing the message the line shows rewrites the line.
    await core.roomLog.update({
      roomId: roomB.id,
      messageId: posted.id,
      parts: [{ type: "text", text: "the line B now shows" }],
    })
    await waitFor(
      () => lastOf(from, roomB.id)?.preview === "the line B now shows",
      "the edited line",
    )

    // A room log emptied of messages leaves no line, and its count goes back to nothing.
    await core.roomLog.remove({ roomId: roomB.id, messageId: posted.id })
    await core.roomLog.remove({ roomId: roomB.id, messageId: card.id })
    await waitFor(() => line(from, roomB.id)?.count === 0, "the emptied index")
    expect(line(from, roomB.id)).toEqual({ count: 0, last: undefined })
  })

  test("an index stored before the summary gets its last line as the core opens", async () => {
    const folder = project()
    const engine = scriptedEngine()
    const roomA = { id: "room_a", name: "room A", duckIds: [], fanOutPerSave: 1 }
    const roomB = { id: "room_b", name: "room B", duckIds: [], fanOutPerSave: 1 }
    const at = 1_700_000_000_000
    // The documents a build from before the summary left behind: both rooms, the message room A
    // ends on, an index carrying the count and no line, and a tab's mark (§11, §12).
    await openDocumentStore({ engine }).write([
      { kind: "room", id: roomA.id, body: roomA },
      { kind: "room", id: roomB.id, body: roomB },
      {
        kind: "room-log-segment",
        id: segmentDocumentId(roomA.id, 1),
        body: {
          roomId: roomA.id,
          index: 1,
          messages: [
            {
              id: "message_1",
              roomId: roomA.id,
              author: "you",
              at,
              parts: [{ type: "text", text: "written before the summary" }],
            },
          ],
        },
      },
      {
        kind: "room-log-index",
        id: roomA.id,
        body: { roomId: roomA.id, segments: [{ index: 1, count: 1, bytes: 200 }] },
      },
      { kind: "unread", id: `${roomA.id}:tab_1`, body: { roomId: roomA.id, tabId: "tab_1", at } },
    ])

    const core = await coreFor(folder, { engine })
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(
      JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }),
    )
    client.receive(JSON.stringify({ v: 1, type: "room.open", payload: { roomId: roomB.id } }))
    await waitFor(
      () => socket.frames.filter((frame) => frame.type === "snapshot").length === 2,
      "the room's snapshot",
    )

    // Room B's snapshot carries room A's index, and the mark: the two documents the sidebar
    // reads a room it has not opened from (§11).
    const opened = socket.frames.filter((frame) => frame.type === "snapshot")[1]
    const documents = payloadOf(opened, "snapshot").documents
    expect(documents).toContainEqual(
      expect.objectContaining({
        kind: "room-log-index",
        id: roomA.id,
        body: expect.objectContaining({
          last: { at, preview: "written before the summary", messageId: "message_1" },
        }),
      }),
    )
    expect(documents).toContainEqual(
      expect.objectContaining({ kind: "unread", id: `${roomA.id}:tab_1` }),
    )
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
      JSON.stringify({ v: 1, id: "req_2", type: "duck.save", payload: { duckId: spec.id, spec, expectedVersion: 0 } }),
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
    expect(second.paths.dataDir).toBe(first.paths.dataDir)
  })

  test("only implemented operations are discoverable", async () => {
    const core = await coreFor(project())

    const missing = CORE_COMMAND_NAMES.filter((name) => name !== "auth").filter(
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

  test("a duck joining a room opens no tab: a tab waits for the duck to have something to show", async () => {
    const core = await coreFor(project())
    const spec = duckSpec({ id: "explainer", tabs: { names: { markdown: "notes" } } })
    await core.registry.save(spec)

    const answer = await core.commands.handle(
      "room.create",
      { name: "the room", duckIds: [spec.id] },
      STUB_CLIENT,
    )

    expect(answer.handled).toBe(true)
    const room = (await core.rooms.list())[0]
    if (room === undefined) throw new Error("room.create made no room")
    expect(await core.rooms.tabs(room.id)).toEqual([])
  })

  test("deleting a chat removes its messages and tabs without affecting another chat", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const room = await core.rooms.create({ name: "to delete" })
    const other = await core.rooms.create({ name: "keep" })
    const file = join(folder.root, "keep.txt")
    writeFileSync(file, "keep on disk")
    await core.commands.handle("workspace.open", { roomId: room.id, path: folder.root }, STUB_CLIENT)
    await core.rooms.createTab({ roomId: room.id, type: "markdown", title: "notes" })
    await core.roomLog.append({ roomId: room.id, author: "you", parts: [{ type: "text", text: "hello" }] })
    await core.roomLog.append({ roomId: other.id, author: "you", parts: [{ type: "text", text: "keep" }] })

    const answer = await core.commands.handle("room.delete", { roomId: room.id }, STUB_CLIENT)

    expect(answer.handled).toBe(true)
    expect(await core.rooms.get(room.id)).toBeUndefined()
    expect(await core.rooms.tabs(room.id)).toEqual([])
    expect(await core.roomLog.messages(room.id)).toEqual([])
    expect(readFileSync(file, "utf8")).toBe("keep on disk")
    const library = await core.documents.read("workspaces", WORKSPACE_LIBRARY)
    expect(library?.body).toMatchObject({ folders: [{ channels: [] }] })
    expect(await core.rooms.get(other.id)).toBeDefined()
    expect(await core.roomLog.messages(other.id)).toHaveLength(1)
  })

  test("clearing a channel empties its chat and starts each of its ducks' conversations over", async () => {
    const resets: string[] = []
    const engine = scriptedEngine()
    const reset = engine.reset.bind(engine)
    engine.reset = async (conversationId) => {
      resets.push(conversationId)
      await reset(conversationId)
    }
    const core = await coreFor(project(), { engine })
    for (const id of ["one", "two"]) await core.registry.save(duckSpec({ id }))
    const room = await core.rooms.create({ name: "the room", duckIds: ["one", "two"] })
    await core.roomLog.append({ roomId: room.id, author: "you", parts: [{ type: "text", text: "hi" }] })

    const answer = await core.commands.handle("room.clear", { roomId: room.id }, STUB_CLIENT)

    expect(answer.handled).toBe(true)
    expect(await core.roomLog.messages(room.id)).toEqual([])
    expect(resets.sort()).toEqual([`${room.id}#one`, `${room.id}#two`])
  })

  test("every channel has the files tab, owned by no duck, and a restart opens no second one", async () => {
    const core = await coreFor(project(), { bundled: true })
    // A channel made before the plugins were there gets the tab when they load.
    const early = await core.rooms.create({ name: "early" })
    await core.load()
    await core.commands.handle("room.create", { name: "late", duckIds: [] }, STUB_CLIENT)
    await core.load()

    for (const room of await core.rooms.list()) {
      const tabs = await core.rooms.tabs(room.id)
      expect(tabs.map((tab) => [tab.type, tab.duckId])).toEqual([[FILES_TAB_TYPE, undefined]])
    }
    expect((await core.rooms.tabs(early.id))[0]?.title).toBe("files")
  })

  describe("a direct message", () => {
    test("is opened once per duck, listed after the channels, with no channel tabs even after a restart", async () => {
      const core = await coreFor(project(), { bundled: true })
      await core.load()
      await core.registry.save(duckSpec({ id: "a", name: "Ada" }))
      const call = async (name: string, data: object) => (await core.commands.handle(name, data, STUB_CLIENT)).payload

      const opened = await call("room.direct.open", { duckId: "a" })
      expect(opened).toMatchObject({ kind: "direct", name: "Ada", duckIds: ["a"] })
      const channel = await call("room.create", { name: "hall", duckIds: ["a"], kind: "direct" })
      // Only `room.direct.open` makes a direct message, whatever a caller adds to `room.create`.
      expect(channel).not.toHaveProperty("kind")
      await core.load()

      expect(await call("room.direct.open", { duckId: "a" })).toEqual(opened)
      expect(await call("room.list", {})).toEqual({ rooms: [channel, opened] })
      const { id: roomId } = opened as Room
      expect(await core.rooms.tabs(roomId)).toEqual([])
    })

    test("is refused for a duck that does not exist, the channel's own agent included", async () => {
      const core = await coreFor(project())
      for (const duckId of ["unknown", "channel"]) {
        await expect(core.commands.handle("room.direct.open", { duckId }, STUB_CLIENT))
          .rejects.toMatchObject({ code: "invalid" })
      }
      expect(await core.rooms.list()).toEqual([])
    })

    test("carries its duck's current name in the debugger, with no channel mark", async () => {
      const engine = scriptedEngine()
      const core = await coreFor(project(), { engine })
      await core.load()
      const saved = await core.registry.save(duckSpec({ id: "a", name: "Old name" }))
      const { id: roomId } = await core.rooms.openDirect({ duckId: "a", name: "Old name" })
      await core.registry.save(duckSpec({ id: "a", name: "Ada" }), saved.version)
      engine.say(conversationFor(roomId, "a"), "Here.")
      const message = await core.roomLog.append({
        roomId, author: "you", parts: [{ type: "text", text: "hello" }], unreadMarks: [],
      })
      await core.wake({ kind: "message", id: message.id, roomId, message })
      await core.idle()

      const snapshot = (await core.commands.handle("debug.snapshot", {}, STUB_CLIENT)).payload as DebugSnapshot
      expect(snapshot.routes.find((route) => route.eventId === message.id)?.roomName).toBe("Ada")
      expect(snapshot.agents.find((agent) => agent.roomId === roomId)?.roomName).toBe("Ada")
    })

    test("is offered to every client", () => {
      expect([...operations["room.direct.open"].expose].sort()).toEqual(["cli", "mcp", "tui", "web"])
    })

    test("refuses to remove its duck without stopping the duck's turn or taking its files", async () => {
      const engine = scriptedEngine()
      const folder = project()
      const core = await coreFor(folder, { engine })
      await core.load()
      await core.registry.save(duckSpec({ id: "a" }))
      const { id: roomId } = await core.rooms.openDirect({ duckId: "a", name: "a" })
      engine.say(conversationFor(roomId, "a"), "Still here.")
      const call = async (name: string, data: object) =>
        (await core.commands.handle(name, { roomId, ...data }, STUB_CLIENT)).payload
      const { id } = await call("workspace.open", { path: folder.root }) as Workspace
      const grant = { duckId: "a", access: "read", context: false, wake: false }
      await call("workspace.change", { id, kind: "grant", grant })

      const started = Promise.withResolvers<void>()
      const gate = Promise.withResolvers<void>()
      const submit = engine.submit.bind(engine)
      engine.submit = async (...args) => {
        started.resolve()
        await gate.promise
        await submit(...args)
      }
      const message = await core.roomLog.append({ roomId, author: "you", parts: [{ type: "text", text: "@a hello" }] })
      const woken = core.wake({ kind: "message", id: message.id, roomId, message })
      await started.promise

      await expect(call("room.roster.remove", { duckId: "a" })).rejects.toMatchObject({ code: "invalid" })

      const library = await core.documents.read("workspaces", WORKSPACE_LIBRARY)
      expect(library?.body).toMatchObject({ folders: [{ channels: [{ roomId, grants: [grant] }] }] })
      gate.resolve()
      await woken
      expect((await core.roomLog.messages(roomId)).at(-1)).toMatchObject({
        author: "a", parts: [{ type: "text", text: "Still here." }],
      })
    })
  })

  test("a duck-owned files tab from before the channel owned it becomes the channel's own", async () => {
    const core = await coreFor(project(), { bundled: true })
    const room = await core.rooms.create({ name: "legacy" })
    await core.documents.write([
      {
        kind: "tab",
        id: "tab_legacy",
        body: {
          id: "tab_legacy",
          roomId: room.id,
          duckId: "watcher",
          type: FILES_TAB_TYPE,
          title: "files",
        },
      },
    ])
    await core.load()

    const tabs = await core.rooms.tabs(room.id)
    expect(tabs.map((tab) => [tab.id, tab.type, tab.duckId, tab.title])).toEqual([
      ["tab_legacy", FILES_TAB_TYPE, undefined, "files"],
    ])
  })

  test("a legacy duck-owned files tab beside the channel's is retired with its unread mark", async () => {
    const core = await coreFor(project(), { bundled: true })
    const room = await core.rooms.create({ name: "both" })
    await core.documents.write([
      {
        kind: "tab",
        id: "tab_legacy",
        body: {
          id: "tab_legacy",
          roomId: room.id,
          duckId: "watcher",
          type: FILES_TAB_TYPE,
          title: "files",
        },
      },
      {
        kind: "tab",
        id: "tab_channel",
        body: { id: "tab_channel", roomId: room.id, type: FILES_TAB_TYPE, title: "files" },
      },
      {
        kind: "unread",
        id: unreadDocumentId(room.id, "tab_legacy"),
        body: { roomId: room.id, tabId: "tab_legacy", at: 10 },
      },
    ])
    await core.load()

    const tabs = await core.rooms.tabs(room.id)
    expect(tabs.map((tab) => [tab.id, tab.duckId])).toEqual([["tab_channel", undefined]])
    expect(await core.documents.read("tab", "tab_legacy")).toBeUndefined()
    expect(await core.documents.read("unread", unreadDocumentId(room.id, "tab_legacy"))).toBeUndefined()
    await core.load()
    expect((await core.rooms.tabs(room.id)).map((tab) => tab.id)).toEqual(["tab_channel"])
  })

  test("the marketplace is every source as one list, and the shipped ducks are installed once", async () => {
    const folder = project()
    const core = await coreFor(folder, { bundled: true })
    await core.load()
    const paths = resolvePaths(join(folder.root, ".data"))

    // A file a person drops in their own folder is a row, without a restart.
    writeFileSync(
      join(paths.configDir, "ducks", "mine.yaml"),
      "name: Mine\ninstructions: Ask one question.\n",
    )
    const listed = await core.commands.handle("market.list", {}, STUB_CLIENT)
    const rows = (listed.payload as { entries: { id: string }[] }).entries
    const ids = rows.map((row) => row.id)
    expect(ids).toContain("mine")
    expect(ids).toContain("canvas")
    expect(ids).toContain("critic")
    expect(new Set(ids).size).toBe(ids.length)

    let shipped = false
    const poll = setInterval(() => {
      void core.registry.get("html").then((spec) => {
        shipped ||= spec !== undefined
      })
    }, 10)
    await waitFor(() => shipped, "the shipped ducks", 5000).finally(() => clearInterval(poll))
    expect((await core.registry.get("syntax"))?.origin).toBe("installed")
    expect(await core.registry.get("mine")).toBeUndefined()

    await core.commands.handle("market.install", { entryId: "mine" }, STUB_CLIENT)
    const original = await core.registry.get("mine")
    if (!original) throw new Error("Missing imported duck")
    expect(original.name).toBe("Mine")

    // Two windows start from the same grant. Both file sources and direct edits use the registry.
    const target = { entryId: "mine", expectedVersion: 1 }
    const edits = await Promise.allSettled([
      core.commands.handle("market.update", target, STUB_CLIENT),
      core.registry.save({ ...original, name: "Edited" }, 1),
    ])
    expect(edits.filter((edit) => edit.status === "fulfilled")).toHaveLength(1)
    await expect(core.commands.handle("market.install", target, STUB_CLIENT)).rejects.toThrow("conflict")
    expect(await core.registry.versions("mine")).toEqual([1, 2])
    expect(await core.registry.version("mine", 2)).toEqual(await core.registry.get("mine"))
  })

  test("settings are the file in the config folder: a write lands there and a read answers it", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const paths = resolvePaths(join(folder.root, ".data"))

    await core.commands.handle(
      "settings.set",
      { settings: { ...SETTINGS, definitionFolders: ["~/team-ducks"] } },
      STUB_CLIENT,
    )

    const file = JSON.parse(readFileSync(paths.settingsFile, "utf8")) as { definitionFolders: string[] }
    expect(file.definitionFolders).toEqual(["~/team-ducks"])
    const read = await core.commands.handle("settings.get", {}, STUB_CLIENT)
    expect(read).toMatchObject({ payload: { definitionFolders: ["~/team-ducks"] } })
  })

  test("named pages keep chat pins and renames through duck saves and content edits", async () => {
    const core = await coreFor(project())
    const spec = duckSpec({ id: "painter", tabs: { names: { html: "sketches" } } })
    await core.registry.save(spec)
    const room = await core.rooms.create({ name: "the room", duckIds: [spec.id] })

    const created = await core.surfaces.create({
      roomId: room.id,
      duckId: spec.id,
      renderer: "html",
      placement: "tab",
      title: "Heap vs stack",
      source: { html: "<p>v1</p>" },
    })
    const [page] = await core.rooms.tabs(room.id)
    expect(page).toMatchObject({ title: "Heap vs stack", pinned: false })
    if (!page) throw new Error("missing page")
    const target = { roomId: room.id, tabId: page.id }
    await core.commands.handle("page.update", { ...target, expectedVersion: 1, change: { title: "My page" } }, STUB_CLIENT)
    await core.commands.handle("page.update", { ...target, expectedVersion: 2, change: { pinned: true } }, STUB_CLIENT)
    await core.surfaces.write(created.surface.id, { source: { html: "v2" } })

    const renamed = { ...spec, tabs: { names: { html: "drawings" } } }
    await core.commands.handle("duck.save", { duckId: spec.id, expectedVersion: 1, spec: renamed }, STUB_CLIENT)
    expect(await core.rooms.tabs(room.id)).toMatchObject([{ type: "html", title: "My page", pinned: true }])
  })

  test("adding to the watch list posts one message naming what was added, and no more", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const room = await core.rooms.create({ name: "the room" })
    const texts = async () =>
      (await core.roomLog.messages(room.id)).flatMap((message) =>
        message.parts.flatMap((part) => ("text" in part ? [part.text] : [])),
      )

    await core.commands.handle("watch.set", { roomId: room.id, paths: [folder.root] }, STUB_CLIENT)
    expect(await texts()).toEqual([`Now watching the folder \`${folder.root}\`.`])

    // The same list again adds nothing, so it says nothing.
    await core.commands.handle("watch.set", { roomId: room.id, paths: [folder.root] }, STUB_CLIENT)
    await core.commands.handle("watch.set", { roomId: room.id, paths: [] }, STUB_CLIENT)
    expect(await texts()).toHaveLength(1)
  })

  test("watch.set keeps full paths, drops duplicates, and refuses a relative one (§7)", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const room = await core.rooms.create({ name: "the room" })
    const socket = testSocket()
    const client = core.clients.attach(socket)
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")

    const entries = [
      "/outside/notes/",
      "/outside/notes/",
      "~/scratch.txt",
      join(folder.root, "src/**"),
    ]
    await core.commands.handle("watch.set", { roomId: room.id, paths: entries }, STUB_CLIENT)

    expect(await core.watch.lists()).toMatchObject([
      {
        roomId: room.id,
        watch: {
          roomId: room.id,
          paths: ["/outside/notes", join(homedir(), "scratch.txt"), join(folder.root, "src/**")],
        },
      },
    ])
    expect(changeKinds(socket.frames)).toContain("room-watch")

    await expect(
      core.commands.handle("watch.set", { roomId: room.id, paths: ["src/**"] }, STUB_CLIENT),
    ).rejects.toThrow('give the full path: "src/**" is not absolute and does not start with ~/')

    // The app's own data folder is refused however the entry is spelled, tested on the
    // normalized path the store would keep (§12).
    await expect(
      core.commands.handle(
        "watch.set",
        { roomId: room.id, paths: [join(folder.root, ".data", "duck.db")] },
        STUB_CLIENT,
      ),
    ).rejects.toThrow("is inside the app's own data folder, which no watch may name")
    // The refused list is not written, so the room keeps the one it had.
    expect((await core.watch.get(room.id)).paths).toEqual([
      "/outside/notes",
      join(homedir(), "scratch.txt"),
      join(folder.root, "src/**"),
    ])
  })

  test("files.pick forwards to the hook and answers its paths, and refuses when no dialog ran (§7)", async () => {
    const folder = project()
    const core = await coreFor(folder)
    const room = await core.rooms.create({ name: "the room" })
    // The hook the watcher registers, stood in for here: the core only forwards (§2, §7).
    core.hooks.register(
      {
        hook: "files.pick",
        handler: () => ({
          paths: [join(folder.root, "src/main.go"), join(folder.root, "notes.md")],
        }),
      },
      "test-picker",
    )

    expect(await core.commands.handle("files.pick", { roomId: room.id }, STUB_CLIENT)).toEqual({
      handled: true,
      payload: { paths: [join(folder.root, "src/main.go"), join(folder.root, "notes.md")] },
    })

    // A cancel is an empty list, and a dialog that never opened is a refusal with its reason.
    core.hooks.unregister("test-picker")
    expect(await core.commands.handle("files.pick", { roomId: room.id }, STUB_CLIENT)).toEqual({
      handled: true,
      payload: { paths: [] },
    })
    core.hooks.register(
      { hook: "files.pick", handler: () => ({ error: "a file dialog is already open" }) },
      "test-picker",
    )
    await expect(
      core.commands.handle("files.pick", { roomId: room.id }, STUB_CLIENT),
    ).rejects.toThrow("a file dialog is already open")
  })

  test("files.complete hands the typed prefix to the hook and answers its choices (§6, §7)", async () => {
    const folder = project()
    const core = await coreFor(folder)
    // The hook the watcher registers, stood in for here: the core only forwards (§2, §6).
    core.hooks.register(
      {
        hook: "files.complete",
        handler: (payload) => ({
          choices: [{ path: join(folder.root, payload.prefix), kind: "file" }],
        }),
      },
      "test-completer",
    )

    expect(
      await core.commands.handle("files.complete", { prefix: "src/a" }, STUB_CLIENT),
    ).toEqual({
      handled: true,
      payload: { choices: [{ path: join(folder.root, "src/a"), kind: "file" }] },
    })

    // With no handler a prefix offers nothing, rather than failing the field that asked (§2).
    core.hooks.unregister("test-completer")
    expect(
      await core.commands.handle("files.complete", { prefix: "src/a" }, STUB_CLIENT),
    ).toEqual({ handled: true, payload: { choices: [] } })
  })

  test("every duck reads a message, and the one that stays silent posts nothing", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()

    const loop = await core.registry.save(duckSpec({ id: "loop", name: "Loop Duck" }))
    const quiet = await core.registry.save(duckSpec({ id: "quiet", name: "Quiet Duck" }))
    const room = await core.rooms.create({ name: "Hall", duckIds: [loop.spec.id, quiet.spec.id] })
    engine.say(conversationFor(room.id, "loop"), "That one is mine: look at the loop.")
    engine.say(conversationFor(room.id, "quiet"), `${SILENT_REPLY}\n`)
    const message = await core.roomLog.append({
      roomId: room.id,
      author: "you",
      parts: [{ type: "text", text: "why does this loop twice?" }],
      unreadMarks: [],
    })

    await core.wake({ kind: "message", id: "wake_m", roomId: room.id, message })

    // Neither duck was named, and both were offered the message.
    expect(engine.turns.map((turn) => turn.conversation).sort()).toEqual(
      [conversationFor(room.id, "loop"), conversationFor(room.id, "quiet")].sort(),
    )
    const authors = (await core.roomLog.messages(room.id)).map((posted) => posted.author)
    expect(authors).toEqual(["you", "loop"])
  })

  test("a duck's answer raises the chat's mark in a room with no tabs, and room.read moves it past (§4)", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()
    const loop = await core.registry.save(duckSpec({ id: "loop", name: "Loop Duck" }))
    const room = await core.rooms.create({ name: "bare", duckIds: [loop.spec.id] })
    engine.say(conversationFor(room.id, "loop"), "Look at the loop.")
    const message = await core.roomLog.append({
      roomId: room.id,
      author: "you",
      parts: [{ type: "text", text: "why does this loop twice?" }],
    })
    expect(await core.rooms.unread(room.id)).toEqual([])

    await core.wake({ kind: "message", id: "wake_bare", roomId: room.id, message })

    const answer = (await core.roomLog.messages(room.id)).at(-1)
    if (answer === undefined) throw new Error("the duck posted nothing")
    expect(answer.author).toBe("loop")
    expect(await core.rooms.unread(room.id)).toEqual([{ roomId: room.id, tabId: CHAT_MARK, at: answer.at }])

    // A mark reads as unread up to and including its own time, so the read has to land after it.
    await waitFor(() => Date.now() > answer.at, "the next millisecond")
    await core.commands.handle("room.read", { roomId: room.id }, STUB_CLIENT)
    const [read] = await core.rooms.unread(room.id)
    expect(read?.at).toBeGreaterThan(answer.at)
  })

  test("a room still answers when one of its ducks is a stored spec this build dropped", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine })
    await core.load()

    const cpp = await core.registry.save(duckSpec({ id: "cpp", name: "C++ Duck Tutor" }))
    engine.stored.set("duck-spec\u0000watcher", {
      kind: "duck-spec",
      id: "watcher",
      version: 1,
      body: { ...duckSpec({ id: "watcher", name: "Watcher" }), origin: "system" },
    })
    const room = await core.rooms.create({ name: "c++", duckIds: ["watcher", cpp.spec.id] })
    engine.say(conversationFor(room.id, "cpp"), "Look at your loop bound.")
    const message = await core.roomLog.append({
      roomId: room.id,
      author: "you",
      parts: [{ type: "text", text: "why does this loop twice?" }],
      unreadMarks: [],
    })

    await core.wake({ kind: "message", id: "wake_stale", roomId: room.id, message })

    const authors = (await core.roomLog.messages(room.id)).map((posted) => posted.author)
    expect(authors).toEqual(["you", "cpp"])
  })

  test("the ducks a message wakes answer at the same time, as many as the room runs at once", async () => {
    const engine = scriptedEngine()
    // A model call that takes a moment, so turns that run beside each other overlap.
    const submit = engine.submit.bind(engine)
    let running = 0
    let most = 0
    engine.submit = async (conversationId, input, ref) => {
      running += 1
      most = Math.max(most, running)
      await new Promise((resolve) => setTimeout(resolve, 20))
      await submit(conversationId, input, ref)
      running -= 1
    }
    const core = await coreFor(project(), { engine })
    await core.load()

    const ids = ["one", "two", "three"]
    for (const id of ids) await core.registry.save(duckSpec({ id, name: `${id} duck` }))
    const room = await core.rooms.create({ name: "Hall", duckIds: ids })
    for (const id of ids) engine.say(conversationFor(room.id, id), `${id} answers`)
    const message = await core.roomLog.append({
      roomId: room.id,
      author: "you",
      parts: [{ type: "text", text: "what do you all think?" }],
      unreadMarks: [],
    })

    await core.wake({ kind: "message", id: "wake_p", roomId: room.id, message })

    expect(most).toBe(DEFAULT_PARALLEL_TURNS_PER_ROOM)
    // Every answer is in the room, none written over by one that landed beside it.
    const authors = (await core.roomLog.messages(room.id)).map((posted) => posted.author)
    expect(authors[0]).toBe("you")
    expect(authors.slice(1).sort()).toEqual([...ids].sort())
  })

  test("a duck's message names the turn that wrote it, and its steps are read from there", async () => {
    const engine = scriptedEngine()
    // The model thinks and calls a tool before it answers, as the transcript records it.
    const submit = engine.submit.bind(engine)
    engine.submit = async (conversationId, input, ref) => {
      await engine.commit({
        conversation: conversationId,
        entry: { kind: "tool-result", callId: "call_1", content: "/work is empty." },
      })
      await submit(conversationId, input, ref)
    }
    const entries = engine.reader.entries.bind(engine.reader)
    engine.reader.entries = async (conversationId, options) =>
      (await entries(conversationId, options)).map((entry) =>
        entry.kind === "assistant"
          ? {
              ...entry,
              thinking: "No files. Ask a question.",
              calls: [{ callId: "call_1", name: "list", args: { path: "/work" } }],
            }
          : entry,
      )
    const core = await coreFor(project(), { engine })
    await core.load()
    await core.registry.save(duckSpec({ id: "loop", name: "Loop Duck" }))
    const room = await core.rooms.create({ name: "Hall", duckIds: ["loop"] })
    engine.say(conversationFor(room.id, "loop"), "Which file?")
    const message = await core.roomLog.append({
      roomId: room.id,
      author: "you",
      parts: [{ type: "text", text: "where?" }],
      unreadMarks: [],
    })
    await core.wake({ kind: "message", id: "wake_s", roomId: room.id, message })

    const posted = (await core.roomLog.messages(room.id)).find((item) => item.author === "loop")
    expect(posted?.turn?.until).toBeDefined()
    const read = await core.commands.handle(
      "message.steps",
      { roomId: room.id, messageId: posted?.id ?? "" },
      STUB_CLIENT,
    )
    expect(read).toEqual({
      handled: true,
      payload: {
        steps: [
          { kind: "thinking", text: "No files. Ask a question." },
          { kind: "tool", name: "list", args: '{"path":"/work"}', output: "/work is empty." },
        ],
      },
    })
    // Your own message was written by no turn.
    expect(
      await core.commands.handle("message.steps", { roomId: room.id, messageId: message.id }, STUB_CLIENT),
    ).toEqual({ handled: true, payload: { steps: [] } })
  })

  test("a model duck's turn answers the call it parked, and the room gets its part", async () => {
    const engine = scriptedEngine()
    const core = await coreFor(project(), { engine, bundled: true })
    await core.load()

    const spec = await core.registry.save(
      duckSpec({
        id: "loop",
        name: "Loop Duck",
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

  describe("a tool call is answered only for a tool the duck holds (§5)", () => {
    /** The folder a room's `/work` mount points at, where a test sees what a command wrote. */
    function workOf(folder: TempProject, roomId: string): string {
      return join(resolvePaths(join(folder.root, ".data")).rooms, roomId, "work")
    }

    /** A duck with one grant, a turn of its own, and the call the engine parks for it. */
    async function parkFor(
      folder: TempProject,
      capabilities: { id: string; config: unknown }[],
      name: string,
      args: unknown,
      arrange?: (core: Awaited<ReturnType<typeof coreFor>>, roomId: string) => Promise<void>,
    ): Promise<{ engine: ScriptedEngine; conversation: string; roomId: string }> {
      const engine = scriptedEngine()
      const core = await coreFor(folder, { engine, bundled: true })
      await core.load()
      const duck = await core.registry.save(
        duckSpec({ id: "loop", name: "Loop Duck", driver: "model", capabilities }),
      )
      const room = await core.rooms.create({ name: "Hall", duckIds: [duck.spec.id] })
      await arrange?.(core, room.id)
      const conversation = conversationFor(room.id, duck.spec.id)
      engine.say(conversation, "Done.")
      engine.park({ conversationId: conversation, callId: "call_1", name, args })

      await core.wake({
        kind: "call",
        id: "wake_1",
        roomId: room.id,
        duckId: duck.spec.id,
        input: "go",
      })
      return { engine, conversation, roomId: room.id }
    }

    /** What the turn was told about the call: the words the model would read back. */
    async function answerFor(engine: ScriptedEngine, conversation: string): Promise<string> {
      const entries = await engine.reader.entries(conversation)
      return entries
        .filter((entry) => entry.kind === "tool-result" && entry.callId === "call_1")
        .map((entry) => entry.content)
        .join("\n")
    }

    for (const granted of [false, true]) {
      test(`the loose file grant (${granted}) takes precedence over a matching legacy glob`, async () => {
        const folder = project()
        const file = join(folder.root, "main.zig")
        const app = join(folder.root, "app")
        mkdirSync(app)
        writeFileSync(file, "only when granted")
        const { engine, conversation } = await parkFor(
          folder, [{ id: "files.read", config: {} }], "read_file", { path: file },
          async (core, roomId) => {
            const glob = join(folder.root, "*.zig")
            const separate = join(folder.root, "lib-*/**/*.zig")
            await core.watch.setList({ roomId, paths: [glob, separate] })
            const call = async (name: string, data: object) =>
              (await core.commands.handle(name, { roomId, ...data }, STUB_CLIENT)).payload
            await call("workspace.open", { path: app })
            const { id } = await call("workspace.open", { kind: "file", path: file }) as Workspace
            expect(await core.watch.scope(roomId)).toMatchObject({ watch: { paths: [separate] }, paused: [glob] })
            if (granted) await call("workspace.change", {
              id, kind: "grant", grant: { duckId: "loop", access: "read", context: false, wake: false },
            })
          },
        )
        expect(await answerFor(engine, conversation)).toContain(granted ? "only when granted" : "not watched")
      })
    }

    test("a duck that holds only the workspace is refused bash, and nothing runs", async () => {
      const folder = project()
      const { engine, conversation, roomId } = await parkFor(
        folder,
        [{ id: "workspace", config: {} }],
        "bash",
        { command: "touch ran.txt" },
      )

      expect(await answerFor(engine, conversation)).toContain(
        'does not hold a tool named "bash"',
      )
      expect(existsSync(join(workOf(folder, roomId), "ran.txt"))).toBe(false)
    })

    test("the same duck calling a tool its capability grants writes its file", async () => {
      const folder = project()
      const { engine, conversation, roomId } = await parkFor(
        folder,
        [{ id: "workspace", config: {} }],
        "write",
        { path: "/work/notes.md", content: "held" },
      )

      expect(await answerFor(engine, conversation)).not.toContain("does not hold")
      expect(readFileSync(join(workOf(folder, roomId), "notes.md"), "utf8")).toBe("held")
    })

    test("a duck granted the shell capability is answered by bash itself, not refused", async () => {
      const folder = project()
      const { engine, conversation } = await parkFor(
        folder,
        [{ id: "shell", config: {} }],
        "bash",
        { command: "touch ran.txt" },
      )

      // A duck granted only `shell` has no `/work` to run in, so bash answers in its own words:
      // the gate let the call through, and the tool decides what it can do.
      expect(await answerFor(engine, conversation)).toBe(
        "This duck does not have /work mounted, so that call cannot run.",
      )
    })

    test("a duck granted shell and workspace runs the command it calls", async () => {
      const folder = project()
      const { engine, conversation, roomId } = await parkFor(
        folder,
        [
          { id: "workspace", config: {} },
          { id: "shell", config: {} },
        ],
        "bash",
        { command: "touch ran.txt" },
      )

      expect(await answerFor(engine, conversation)).not.toContain("does not hold")
      expect(existsSync(join(workOf(folder, roomId), "ran.txt"))).toBe(true)
    })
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

  describe("commands", () => {
    test("surface.read uses the live renderer's addresses and ignores IDs nested in props", async () => {
      const core = await coreFor(project(), { bundled: true })
      const { id: roomId } = await core.rooms.create({ name: "Canvas" })
      const examples = [
        { renderer: "openui" as const, source: 'root = Section("About", [intro])\nintro = Text("Hello")',
          ids: ["root", "intro"] },
        { renderer: "json-render" as const, source: { root: "chart", elements: {
          chart: { type: "diagram", props: {
            kind: "flow", nodes: [{ id: "inner", label: "Hello" }], edges: [], svg: "<svg/>" },
          },
        } }, ids: ["chart"] },
      ]
      const reads = await Promise.all(examples.map(async ({ renderer, source, ids }) => {
        const { surface } = await core.surfaces.create({ roomId, duckId: "sr", renderer, placement: "tab", source })
        const read = () => core.commands.handle("surface.read", { surfaceId: surface.id }, STUB_CLIENT)
        expect((await read()).payload).toMatchObject({ surface, source, elementIds: [] })
        return async () => {
          expect(core.services.renderers.get(renderer)?.validate(source)).toEqual([])
          expect((await read()).payload).toMatchObject({ surface, source, elementIds: ids })
        }
      }))
      await core.load()
      await Promise.all(reads.map((check) => check()))
    })

    test("tab.list serves Markdown and panel labels only from the selected room, with no duplicate surfaces", async () => {
      const core = await coreFor(project())
      const { id: roomId } = await core.rooms.create({ name: "Pages" })
      const note = { id: "note", roomId, type: "markdown", duckId: "sr", title: "Notes", text: "# Read me" }
      const [panel] = await Promise.all([
        core.rooms.openChannelTab({ roomId, type: "panel", title: "Panel" }),
        core.documents.write([{ kind: "tab", id: note.id, body: note }]),
        core.rooms.createTab({ roomId: "elsewhere", type: "panel", title: "Private" }),
        core.surfaces.create({ roomId, duckId: "sr", renderer: "html", placement: "tab", source: {} }),
      ])
      await core.documents.write([{ kind: "tab", id: panel.id, body: { ...panel, text: "private panel data" } }])
      const list = (surface: "web" | "cli" | "mcp" | "tui") =>
        core.commands.invoke("tab.list", { roomId }, { ...STUB_CLIENT, surface })
      const result = await list("tui")
      if (!result.ok) throw new Error(result.error.message)
      const { tabs, pages } = result.payload as { tabs: unknown[]; pages: { id: string; roomId: string; version: number }[] }
      expect(tabs).toEqual([panel, note])
      expect(pages).toHaveLength(2)
      expect(pages.every(page => page.roomId === roomId && page.version === 1 && !("text" in page))).toBe(true)
      expect(pages.find(page => page.id === note.id)).toMatchObject({ title: "Notes" })
      expect(JSON.stringify(result)).not.toContain("private panel data")
      const denied = await Promise.all([list("web"), list("cli"), list("mcp")])
      for (const reply of denied) expect(reply.ok).toBe(false)
    })

    test("typed and enveloped terminal reads share the same room checks without document events", async () => {
      const core = await coreFor(project())
      const socket = testSocket()
      const token = "local-session"
      const peer = core.clients.attach(socket, { transport: "pipe", token })
      const send = (id: string, type: string, payload: unknown) =>
        peer.receive(JSON.stringify({ v: 1, id, type, payload }))
      send("auth", "auth", { token, surface: "tui" })
      await waitFor(() => peer.authed, "terminal authentication")
      const { id: roomId } = await core.rooms.create({ name: "Pages" })
      const { surface: { id: surfaceId } } = await core.surfaces.create({
        roomId, duckId: "sr", renderer: "markdown", placement: "inline", source: "unrequested body",
      })
      await core.rooms.createTab({ roomId, type: "panel", title: "Panel" })
      send("tabs", "tab.list", { roomId })
      send("unscoped", "surface.read", { surfaceId, version: 1 })
      send("draft", "operation.invoke", { id: "surface.read", input: { surfaceId, roomId } })
      send("foreign", "operation.invoke", { id: "surface.versions", input: { surfaceId, roomId: "other" } })
      send("open", "operation.invoke", { id: "room.open", input: { roomId } })
      const post = { roomId, text: "draft", logEpoch: 0, sendId: crypto.randomUUID() }
      send("context", "message.post", { ...post, contextId: "pin", ticket: "private" })
      send("receipt", "message.post", { roomId, text: "missing id" })
      send("reference", "operation.invoke", { id: "message.post", input: { ...post, refs: [{ kind: "surface", id: surfaceId }] } })
      send("settings", "settings.get", {})
      send("secret", "operation.invoke", { id: "settings.update", input: { revision: "x", capabilityDefaults: {}, key: {} } })
      send("picker", "workspace.browse", { path: "/", picker: "file" })
      send("library", "workspace.list", {})
      send("forget", "workspace.change", { id: "sample", kind: "forget" })
      const denied = ["unscoped", "draft", "foreign", "open", "context", "receipt", "reference", "settings", "secret", "picker", "library", "forget"]
      await waitFor(() => socket.frames.length >= denied.length + 2, "terminal replies")
      expect(socket.frames.every((frame) => frame.type === "reply")).toBe(true)
      expect(socket.frames.find((frame) => frame.id === "tabs")).toMatchObject({
        ok: true, payload: { tabs: [{ roomId, title: "Panel" }] },
      })
      expect(await core.roomLog.messages(roomId)).toEqual([])
      for (const id of denied) {
        expect(socket.frames.find((frame) => frame.id === id)).toMatchObject({ ok: false, error: { code: "refused" } })
      }
      expect(JSON.stringify(socket.frames)).not.toContain("unrequested body")
      peer.closed()
    })

    test("the terminal can read only published versions in the selected room", async () => {
      const core = await coreFor(project())
      const { id: roomId } = await core.rooms.create({ name: "History" })
      const { surface: { id: surfaceId } } = await core.surfaces.create({
        roomId, duckId: "sr", renderer: "markdown", placement: "inline", source: "v1",
      })
      await core.surfaces.write(surfaceId, { source: "v2" })
      await core.surfaces.draft("conversation", surfaceId, { source: "private draft" })
      const client = { ...STUB_CLIENT, surface: "tui" as const }
      const read = (input: object) => core.commands.invoke("surface.read", input, client)
      const history = (input: object) => core.commands.invoke("surface.versions", input, client)
      expect(await read({ surfaceId, roomId, version: 1 })).toMatchObject({
        ok: true, payload: { source: "v1", surface: { id: surfaceId, roomId, version: 1 }, elementIds: [] },
      })
      expect(await history({ surfaceId, roomId })).toMatchObject({
        ok: true, payload: { versions: [{ version: 1 }, { version: 2 }] },
      })
      const denied = await Promise.all([
        read({ surfaceId, roomId }), read({ surfaceId, version: 1 }), read({ surfaceId, roomId, version: 3 }),
        read({ surfaceId, roomId: "elsewhere", version: 1 }), history({ surfaceId }),
        history({ surfaceId, roomId: "elsewhere" }),
      ])
      for (const reply of denied) expect(reply.ok).toBe(false)
      expect(JSON.stringify(denied)).not.toContain("private draft")
    })

    test("surface.versions lists all versions of a surface", async () => {
      const core = await coreFor(project())
      const spec = await core.registry.save(duckSpec({ id: "sv", name: "Surface Versions" }))
      const room = await core.rooms.create({ name: "SV", duckIds: [spec.spec.id] })
      const stored = await core.surfaces.create({
        roomId: room.id,
        duckId: spec.spec.id,
        renderer: "markdown" as const,
        placement: "inline" as const,
        source: { text: "v1" },
      })

      await core.surfaces.write(stored.surface.id, { source: { text: "v2" } })

      const answer = await core.commands.handle(
        "surface.versions",
        { surfaceId: stored.surface.id },
        STUB_CLIENT,
      )
      expect(answer.handled).toBe(true)
      const result = answer.payload as { versions: { id: string; version: number }[] }
      expect(result.versions).toHaveLength(2)
      expect(result.versions[0]).toMatchObject({ id: stored.surface.id, version: 1 })
      expect(result.versions[1]).toMatchObject({ id: stored.surface.id, version: 2 })
    })

    test("prompt.resolve returns a resolved prompt for a duck", async () => {
      const core = await coreFor(project())
      const spec = await core.registry.save(duckSpec({ id: "pr", name: "Prompt Duck" }))

      const answer = await core.commands.handle(
        "prompt.resolve",
        { duckId: spec.spec.id },
        STUB_CLIENT,
      )
      expect(answer.handled).toBe(true)
      const result = answer.payload as {
        duckId: string
        system: string
        sections: unknown[]
        tools: unknown[]
        input: unknown
        model: unknown
        estimate: { tokens: number; costUsd: number }
      }
      expect(result.duckId).toBe(spec.spec.id)
      expect(typeof result.system).toBe("string")
      expect(Array.isArray(result.sections)).toBe(true)
      expect(Array.isArray(result.tools)).toBe(true)
      expect(result.input).toBeDefined()
      expect(result.model).toBeDefined()
      expect(result.estimate).toMatchObject({ tokens: 0, costUsd: 0 })
    })

    test("replay.list returns changes recorded via watch", async () => {
      const core = await coreFor(project())
      const spec = await core.registry.save(duckSpec({ id: "rl", name: "Replay List" }))
      const room = await core.rooms.create({ name: "RL", duckIds: [spec.spec.id] })

      await core.watch.settleCard({
        kind: "change",
        roomId: room.id,
        at: Date.now(),
        change: {
          id: "change_1",
          roomId: room.id,
          path: "test.txt",
          at: Date.now(),
          hash: "abc123",
          diff: "+hello world",
        },
        part: { type: "text", text: "watched change" },
      })

      const answer = await core.commands.handle("replay.list", { roomId: room.id }, STUB_CLIENT)
      expect(answer.handled).toBe(true)
      const result = answer.payload as { changes: unknown[] }
      expect(result.changes.length).toBeGreaterThanOrEqual(1)
      expect(result.changes[0]).toMatchObject({ id: "change_1", path: "test.txt" })
    })

    test("replay.run replays a change in a scratch conversation", async () => {
      const engine = scriptedEngine()
      const core = await coreFor(project(), { engine })
      const spec = await core.registry.save(duckSpec({ id: "rr", name: "Replay Run" }))
      const room = await core.rooms.create({ name: "RR", duckIds: [spec.spec.id] })
      await core.watch.setList({ roomId: room.id, paths: ["/project/greeting.txt"] })

      await core.watch.settleCard({
        kind: "change",
        roomId: room.id,
        at: Date.now(),
        change: {
          id: "change_replay",
          roomId: room.id,
          path: "/project/greeting.txt",
          at: Date.now(),
          hash: "def456",
          diff: "+Hello",
        },
        part: { type: "text", text: "change" },
      })

      const answer = await core.commands.handle(
        "replay.run",
        { duckId: spec.spec.id, changeId: "change_replay" },
        STUB_CLIENT,
      )
      expect(answer.handled).toBe(true)
      const result = answer.payload as {
        conversationId: string
        parts: unknown[]
        timings: Record<string, number>
        tokens: number
        costUsd: number
      }
      expect(typeof result.conversationId).toBe("string")
      expect(result.conversationId).toMatch(/^scratch-replay-/)
      expect(Array.isArray(result.parts)).toBe(true)
      expect(typeof result.tokens).toBe("number")
      expect(typeof result.costUsd).toBe("number")

      // A replay posts nothing, so its result says what the posted message would have.
      const submit = engine.submit.bind(engine)
      engine.submit = async (id, input, ref) => {
        engine.cutOff(id, "half a sent")
        await submit(id, input, ref)
      }
      const cut = await core.commands.handle(
        "replay.run",
        { duckId: spec.spec.id, changeId: "change_replay" },
        STUB_CLIENT,
      )
      expect((cut.payload as { parts: unknown[] }).parts).toEqual([
        { type: "text", text: "half a sent" },
        { type: "data-warning", data: { level: "warn", title: "Reply cut off", text: "The model reached its output limit before it finished." } },
      ])
    })

    test("a wake writes its delivery before the turn and ends it with the turn", async () => {
      const engine = scriptedEngine()
      const core = await coreFor(project(), { engine })
      await core.registry.save(duckSpec({ id: "loop", name: "Loop Duck" }))
      const room = await core.rooms.create({ name: "Hall", duckIds: ["loop"] })
      // What the store holds at the moment the model is called.
      const submit = engine.submit.bind(engine)
      let during: string[] = []
      engine.submit = async (...args) => {
        during = (await core.deliveries.open()).map((item) => `${item.duckId}:${item.state}`)
        await submit(...args)
      }
      engine.say(conversationFor(room.id, "loop"), "Which file?")
      const message = await core.roomLog.append({
        roomId: room.id, author: "you", parts: [{ type: "text", text: "where?" }], unreadMarks: [],
      })

      await core.wake({ kind: "message", id: message.id, roomId: room.id, message })

      expect(during).toEqual(["loop:running"])
      expect(await core.deliveries.open()).toEqual([])
      expect(await core.deliveries.list(room.id)).toMatchObject([
        { duckId: "loop", event: { kind: "message", id: message.id }, cause: "person", lane: "manual", state: "ok" },
      ])
    })

    for (const ending of ["dies", "is closed"] as const) {
      test(`a message still waiting when the app ${ending} is answered after the restart`, async () => {
        const folder = project()
        const engine = scriptedEngine()
        const host = testHost()
        const ducks = ["one", "two", "three"]
        // The first run never gets an answer from the model, so the third duck never starts.
        const submit = engine.submit.bind(engine)
        engine.submit = () => new Promise<void>(() => {})
        const first = await coreFor(folder, { engine, host })
        await first.load()
        for (const id of ducks) await first.registry.save(duckSpec({ id, name: `${id} duck` }))
        const room = await first.rooms.create({ name: "Hall", duckIds: ducks })
        const message = await first.roomLog.append({
          roomId: room.id, author: "you", parts: [{ type: "text", text: "what do you think?" }], unreadMarks: [],
        })
        void first.wake({ kind: "message", id: message.id, roomId: room.id, message }).catch(() => {})
        const states = async (core: typeof first) =>
          Object.fromEntries((await core.deliveries.list(room.id)).map((item) => [item.duckId, item.state]))
        while (Object.values(await states(first)).filter((state) => state === "running").length < DEFAULT_PARALLEL_TURNS_PER_ROOM) {
          await new Promise((resolve) => setTimeout(resolve, 5))
        }
        expect(await states(first)).toEqual({ one: "running", two: "running", three: "queued" })
        if (ending === "is closed") {
          first.close()
          await new Promise((resolve) => setTimeout(resolve, 20))
          expect((await states(first)).three).toBe("queued")
        }

        engine.submit = submit
        engine.say(conversationFor(room.id, "three"), "Here is my view.")
        // A process that died still holds its folder's lock in this one, so the restart is given a
        // folder of its own; what it restarts from is the database and the engine, which it shares.
        const second = await coreFor(ending === "dies" ? project() : folder, { engine, host })
        // The turns that were running ended with the process; the one that never began is still to do.
        expect(await states(second)).toEqual({ one: "interrupted", two: "interrupted", three: "queued" })
        await second.load()
        await second.idle()

        expect(await states(second)).toEqual({ one: "interrupted", two: "interrupted", three: "ok" })
        const authors = (await second.roomLog.messages(room.id)).map((posted) => posted.author)
        expect(authors).toEqual(["you", "three"])
      })
    }

    test("room.settings.set writes what it names, keeps the rest, and refuses a limit out of bounds", async () => {
      const core = await coreFor(project())
      const room = await core.rooms.create({ name: "Hall", duckIds: [] })
      const set = (settings: object) =>
        core.commands.handle("room.settings.set", { roomId: room.id, settings }, STUB_CLIENT)

      await set({ description: "C++ exercises", parallelLimit: 5 })
      const agent = { enabled: true, rules: ["tests go to duck"], certainty: 0.7 }
      const changed = (await set({ agent })).payload

      expect(changed).toMatchObject({ name: "Hall", description: "C++ exercises", parallelLimit: 5, agent })
      expect(await core.rooms.get(room.id)).toMatchObject({ description: "C++ exercises", parallelLimit: 5, agent })
      await expect(set({ parallelLimit: 0 })).rejects.toThrow()
      await expect(set({ parallelLimit: 9 })).rejects.toThrow()
      await expect(set({ agent: { ...agent, certainty: 2 } })).rejects.toThrow()
    })

    test("raising a room's ducks at once starts the duck that was waiting", async () => {
      const engine = scriptedEngine()
      const submit = engine.submit.bind(engine)
      const gates: (() => void)[] = []
      engine.submit = async (...args) => {
        await new Promise<void>((resolve) => gates.push(resolve))
        await submit(...args)
      }
      const core = await coreFor(project(), { engine })
      const ducks = ["one", "two", "three"]
      for (const id of ducks) await core.registry.save(duckSpec({ id, name: `${id} duck` }))
      const room = await core.rooms.create({ name: "Hall", duckIds: ducks })
      const message = await core.roomLog.append({
        roomId: room.id, author: "you", parts: [{ type: "text", text: "all of you?" }], unreadMarks: [],
      })
      const woken = core.wake({ kind: "message", id: message.id, roomId: room.id, message })
      const waitFor = async (count: number) => {
        while (gates.length < count) await new Promise((resolve) => setTimeout(resolve, 5))
      }
      await waitFor(DEFAULT_PARALLEL_TURNS_PER_ROOM)
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(gates).toHaveLength(DEFAULT_PARALLEL_TURNS_PER_ROOM)

      await core.commands.handle("room.settings.set", { roomId: room.id, settings: { parallelLimit: 3 } }, STUB_CLIENT)
      await waitFor(3)

      for (const open of gates) open()
      await woken
    })

    describe("a channel with its own agent", () => {
      /** A core with the repo's plugins, two ducks in a channel whose agent is on, and Jev answering `scores`. */
      async function channelWith(scores: Record<string, number> | "down") {
        const engine = scriptedEngine()
        const core = await coreFor(project(), {
          engine, bundled: true, secrets: memorySecrets({ openrouter: "test-key" }),
        })
        await core.load()
        for (const id of ["one", "two"]) {
          await core.registry.save(duckSpec({ id, name: `${id} duck`, description: `Covers ${id}.` }))
        }
        const room = await core.rooms.create({ name: "Hall", duckIds: ["one", "two"] })
        await core.commands.handle("room.settings.set", {
          roomId: room.id, settings: { agent: { enabled: true, rules: [], certainty: 0.6 } },
        }, STUB_CLIENT)
        const asked: unknown[] = []
        const post = async (text: string) => {
          const message = await core.roomLog.append({
            roomId: room.id, author: "you", parts: [{ type: "text", text }], unreadMarks: [],
          })
          const real = globalThis.fetch
          globalThis.fetch = (async (_url: string, init: RequestInit) => {
            asked.push(JSON.parse(String(init.body)))
            if (scores === "down") throw new Error("network down")
            const answers = Object.fromEntries(Object.entries(scores).map(([id, noul]) => [id, { type: "noul", noul }]))
            return new Response(JSON.stringify({ answers }), { status: 200 })
          }) as never
          try {
            await core.wake({ kind: "message", id: message.id, roomId: room.id, message })
            await core.idle()
          } finally {
            globalThis.fetch = real
          }
          return message
        }
        const authors = async () => (await core.roomLog.messages(room.id)).map((posted) => posted.author)
        return { core, engine, room, asked, post, authors }
      }

      test("the check picks a duck: it answers, the others and the model are not asked", async () => {
        const { core, engine, room, asked, post, authors } = await channelWith({ one: 0.93, two: 0.05, channel: 0.3 })
        engine.say(conversationFor(room.id, "one"), "That one is mine.")

        await post("a question for one")

        expect(asked).toHaveLength(1)
        expect(await authors()).toEqual(["you", "one"])
        // Only the picked duck reached the model; the channel's own turn made no model call.
        expect(engine.turns.map((turn) => turn.conversation)).toEqual([conversationFor(room.id, "one")])
        const rows = (await core.deliveries.list(room.id)).reverse()
        expect(rows.map((row) => [row.duckId, row.cause, row.state])).toEqual([
          ["channel", "person", "ok"],
          ["one", "channel", "ok"],
        ])
        expect(rows[1]?.causedBy).toBe(rows[0]?.id)
      })

      test("the debugger's routes show who a message reached, by whom, and the check's scores", async () => {
        const scores = { one: 0.93, two: 0.05, channel: 0.3 }
        const { core, engine, room, post } = await channelWith(scores)
        engine.say(conversationFor(room.id, "one"), "That one is mine.")
        const message = await post("a question for one")

        const snapshot = (await core.commands.handle("debug.snapshot", {}, STUB_CLIENT)).payload as DebugSnapshot
        const route = snapshot.routes.find((item) => item.eventId === message.id)

        expect(route).toMatchObject({ roomName: "#Hall", text: "a question for one" })
        expect(route?.steps.map((step) => [step.duckName, step.cause, step.state])).toEqual([
          ["#Hall", "person", "ok"],
          ["one duck", "channel", "ok"],
        ])
        expect(route?.steps[0]?.decision).toEqual({ scores, certainty: 0.6 })
        expect(route?.steps[1]?.causedBy).toBe(route?.steps[0]?.id)
      })

      test("the check says the channel should answer: it answers with the model, under its own name", async () => {
        const { engine, room, post, authors } = await channelWith({ one: 0.2, two: 0.1, channel: 0.9 })
        engine.say(conversationFor(room.id, "channel"), "This channel is for exercises.")

        await post("hey, what is this channel for?")

        expect(await authors()).toEqual(["you", "channel"])
        expect(engine.turns.map((turn) => turn.conversation)).toEqual([conversationFor(room.id, "channel")])
        // It is told who the ducks are, and it holds the tool that hands a message to them.
        const config = engine.configs.find((item) => item.conversation === conversationFor(room.id, "channel"))?.config
        expect(config?.system).toContain("one duck (id one")
        expect(config?.tools.map((tool) => tool.name)).toContain("hand_off")
      })

      test("the channel's model hands the message off with its tool, and the duck answers", async () => {
        const { core, engine, room, post, authors } = await channelWith({ one: 0.2, two: 0.1, channel: 0.9 })
        engine.park({
          conversationId: conversationFor(room.id, "channel"), callId: "call_h", name: "hand_off", args: { duckIds: ["two"] },
        })
        engine.say(conversationFor(room.id, "two"), "Mine.")

        await post("something only the model can place")

        expect(await authors()).toContain("two")
        const rows = await core.deliveries.list(room.id)
        expect(rows.find((row) => row.duckId === "two")).toMatchObject({ cause: "channel", state: "ok" })
      })

      test("the check cannot answer: the model decides, and the message is not lost", async () => {
        const { engine, room, post, authors } = await channelWith("down")
        engine.say(conversationFor(room.id, "channel"), "Let me see.")

        await post("anything")

        expect(await authors()).toEqual(["you", "channel"])
      })

      test("a message that opens by naming a duck goes to it with no check at all", async () => {
        const { engine, room, asked, post, authors } = await channelWith({ one: 0.9, two: 0.9, channel: 0.1 })
        engine.say(conversationFor(room.id, "two"), "Here.")

        await post("@two duck look at this")

        expect(asked).toEqual([])
        expect(await authors()).toEqual(["you", "two"])
      })

      test("only the channel's running turn hands a message off", async () => {
        const { core, room } = await channelWith({ one: 0.9 })

        expect(await core.services.ducks.handOff({
          roomId: room.id, conversationId: conversationFor(room.id, "one"), duckIds: ["two"],
        })).toMatchObject({ kind: "refused" })
        // The channel itself, with no turn running, has nothing to hand off either.
        expect(await core.services.ducks.handOff({
          roomId: room.id, conversationId: conversationFor(room.id, "channel"), duckIds: ["two"],
        })).toMatchObject({ kind: "refused" })
      })
    })

    test("reactions.list returns reaction records", async () => {
      const core = await coreFor(project())
      const spec = await core.registry.save(duckSpec({ id: "rx", name: "Reaction Duck" }))
      const room = await core.rooms.create({ name: "RX", duckIds: [spec.spec.id] })

      // The reaction record is the deliveries that ended: one still waiting is not in it.
      const ended = await core.deliveries.enqueue({
        roomId: room.id,
        duckId: spec.spec.id,
        event: { kind: "message", id: "msg_rx" },
        cause: "person",
        why: "test why",
        lane: "manual",
        resumable: true,
        queue: "idle",
      })
      await core.deliveries.settle(ended.id, {
        state: "ok",
        hook: { drop: false, wake: [] },
        tokens: 42,
        costUsd: 0.01,
        timings: { firstToken: 100, settled: 200 },
      })
      await core.deliveries.enqueue({
        roomId: room.id,
        duckId: spec.spec.id,
        event: { kind: "message", id: "msg_waiting" },
        cause: "person",
        why: "still waiting",
        lane: "manual",
        resumable: true,
        queue: "queued",
      })

      const answer = await core.commands.handle("reactions.list", { roomId: room.id }, STUB_CLIENT)
      expect(answer.handled).toBe(true)
      const result = answer.payload as { records: unknown[] }
      expect(result.records).toHaveLength(1)
      expect(result.records[0]).toMatchObject({
        eventId: "msg_rx",
        duckId: spec.spec.id,
        why: "test why",
        queue: "idle",
        status: "ok",
        tokens: 42,
        costUsd: 0.01,
      })
    })

    test("terminal settings preserve private values and refuse fields outside the registered form", async () => {
      const core = await coreFor(project(), { bundled: true })
      await core.load()
      const client = { ...STUB_CLIENT, surface: "tui" as const }
      const secret = "never-on-the-terminal-wire"
      const settings = {
        ...SETTINGS,
        providers: { faux: { env: { TOKEN: secret }, config: { token: secret } } },
        saveFolders: { markdown: secret },
        capabilityDefaults: {
          canvas: { renderer: "json-render", titles: { openui: "Book", extra: secret }, hidden: secret },
          private: { command: secret },
        },
      }
      await core.commands.handle("settings.set", { settings }, STUB_CLIENT)
      const visible = await core.commands.invoke("settings.public", {}, client)
      if (!visible.ok) throw new Error(visible.error.message)
      const { revision, defaultModel, capabilityDefaults } = operations["settings.public"].output.parse(visible.payload)
      expect(JSON.stringify(visible)).not.toContain(secret)
      expect(capabilityDefaults).toEqual({ canvas: { renderer: "json-render", titles: { openui: "Book" } } })
      const save = (patch: object) => core.commands.invoke("settings.update", { revision, defaultModel, capabilityDefaults, ...patch }, client)
      const denied = await Promise.all([
        save({ providers: {} }), save({ mcp: { servers: {} } }), save({ customAgents: [] }), save({ key: {} }),
        save({ defaultModel: { provider: "not-listed", model: "no" } }),
        save({ capabilityDefaults: { private: {} } }),
        save({ capabilityDefaults: { canvas: { renderer: "invalid" } } }),
        save({ capabilityDefaults: { canvas: { renderer: "openui", titles: { extra: "override" } } } }),
        core.commands.invoke("settings.set", { settings: SETTINGS }, client),
        core.commands.invoke("settings.public", {}, { ...client, surface: "cli" }),
      ])
      for (const result of denied) expect(result.ok).toBe(false)
      expect(JSON.stringify(denied)).not.toContain(secret)
      expect(await save({ capabilityDefaults: { canvas: { renderer: "openui" } } })).toEqual({ ok: true, payload: null })
      expect(await save({})).toMatchObject({ ok: false, error: { code: "conflict" } })
      const stored = await core.commands.handle("settings.get", {}, STUB_CLIENT)
      expect(stored.payload).toEqual({ ...settings, capabilityDefaults: {
        canvas: { renderer: "openui", titles: { extra: secret }, hidden: secret }, private: { command: secret },
      } })
    })

    test("settings.set writes and settings.get reads app settings", async () => {
      const core = await coreFor(project())

      const newSettings: Settings = {
        providers: {},
        defaultModel: { provider: "test-p", model: "test-m" },
        capabilityDefaults: {},
        mcp: { servers: {} },
        saveFolders: {},
        definitionFolders: [],
        customAgents: [],
        localDetection: true,
      }

      const setResult = await core.commands.handle(
        "settings.set",
        { settings: newSettings },
        STUB_CLIENT,
      )
      expect(setResult.handled).toBe(true)
      expect(setResult.payload).toBeNull()

      const getResult = await core.commands.handle("settings.get", {}, STUB_CLIENT)
      expect(getResult.handled).toBe(true)
      expect(getResult.payload).toMatchObject(newSettings)
    })

    test("settings.set puts the key in the store and nowhere the page can read (§11)", async () => {
      const folder = project()
      const secrets = memorySecrets()
      const log = createLogger({ sink: () => {} })
      const core = await coreFor(folder, { secrets, log })
      const secret = "sk-never-echoed"

      await core.commands.handle(
        "settings.set",
        { settings: SETTINGS, key: { provider: "faux", value: secret } },
        STUB_CLIENT,
      )

      expect(await secrets.get("faux")).toBe(secret)

      const read = await core.commands.handle("settings.get", {}, STUB_CLIENT)
      expect(read.handled).toBe(true)
      expect(JSON.stringify(read.payload)).not.toContain(secret)
      expect(JSON.stringify(log.entries())).not.toContain(secret)
      const listed = await core.commands.handle("providers.list", {}, STUB_CLIENT)
      expect(JSON.stringify(listed.payload)).not.toContain(secret)
      for (const file of filesUnder(folder.root)) {
        expect(readFileSync(file, "utf8")).not.toContain(secret)
      }
    })

    test("a null value takes the key out of the store and leaves the document alone (§11)", async () => {
      const secrets = memorySecrets({ faux: "sk-saved" })
      const core = await coreFor(project(), { secrets })

      await core.commands.handle(
        "settings.set",
        { settings: SETTINGS, key: { provider: "faux", value: null } },
        STUB_CLIENT,
      )

      expect(await secrets.get("faux")).toBeUndefined()
      const read = await core.commands.handle("settings.get", {}, STUB_CLIENT)
      expect(read.payload).toEqual(SETTINGS)
    })

    test("says the key store is missing, and refuses to pretend a key was saved (§11)", async () => {
      const absent: SecretStore = { ...memorySecrets(), available: async () => false }
      // A provider that takes keys is listed, so what refuses the write is the missing store alone.
      const core = await coreFor(project(), {
        secrets: absent,
        providers: [engineSource(["faux"]), providerSource()],
      })

      const answer = await core.commands.handle("providers.list", {}, STUB_CLIENT)
      const payload = answer.payload
      const available =
        payload !== null && typeof payload === "object" && "keyStoreAvailable" in payload
          ? payload.keyStoreAvailable
          : undefined
      expect(available).toBe(false)

      await expect(
        core.commands.handle(
          "settings.set",
          { settings: SETTINGS, key: { provider: "faux", value: "sk-x" } },
          STUB_CLIENT,
        ),
      ).rejects.toThrow(/secret store is unavailable/)
    })

    test("a key the store refuses is a refused command, and the settings are written (§11)", async () => {
      const secrets = memorySecrets()
      const locked: SecretStore = {
        ...secrets,
        set: async () => {
          throw new Error("the keychain is locked")
        },
      }
      const core = await coreFor(project(), { secrets: locked })

      const refused = await core.commands
        .handle(
          "settings.set",
          { settings: SETTINGS, key: { provider: "faux", value: "sk-x" } },
          STUB_CLIENT,
        )
        .then(() => undefined)
        .catch((error: unknown) => error)

      expect(refused).toBeInstanceOf(CommandRefusedError)
      if (!(refused instanceof CommandRefusedError)) throw refused
      expect(refused.message).toContain("secret store is unavailable")
      // The settings land first and the key is the last thing written, so the refusal takes the key
      // away and leaves the document the person saved (§11).
      const after = await core.commands.handle("settings.get", {}, STUB_CLIENT)
      expect(after.payload).toEqual(SETTINGS)
      expect(await secrets.get("faux")).toBeUndefined()
    })

    test("refuses a key for a provider whose source reports none (§11)", async () => {
      const secrets = memorySecrets()
      const core = await coreFor(project(), { secrets, providers: [providerSource()] })

      const refused = await core.commands
        .handle(
          "settings.set",
          { settings: SETTINGS, key: { provider: "claude", value: "sk-x" } },
          STUB_CLIENT,
        )
        .then(() => undefined)
        .catch((error: unknown) => error)

      expect(refused).toBeInstanceOf(CommandRefusedError)
      if (!(refused instanceof CommandRefusedError)) throw refused
      expect(refused.message).toContain("takes no key")
      expect(await secrets.get("claude")).toBeUndefined()
    })

    test("a settings write that fails leaves the store untouched (§11)", async () => {
      const folder = project()
      const secrets = memorySecrets({ faux: "sk-before" })
      const core = await coreFor(folder, { secrets })

      // The settings file cannot be written: a folder stands where the file goes.
      const file = resolvePaths(join(folder.root, ".data")).settingsFile
      rmSync(file, { force: true })
      mkdirSync(file)

      const refused = await core.commands
        .handle(
          "settings.set",
          { settings: SETTINGS, key: { provider: "faux", value: "sk-after" } },
          STUB_CLIENT,
        )
        .then(() => undefined)
        .catch((error: unknown) => error)

      expect(refused).not.toBeUndefined()
      expect(await secrets.get("faux")).toBe("sk-before")
    })

    test("providers.list answers what the sources offer (§3)", async () => {
      const core = await coreFor(project(), { providers: [providerSource()] })

      const answer = await core.commands.handle("providers.list", {}, STUB_CLIENT)
      expect(answer.handled).toBe(true)
      const result = answer.payload as { providers: Provider[] }
      expect(result.providers.map((provider) => provider.id)).toEqual(["claude"])
      expect(result.providers[0]?.driver).toBe("claude-agent")
    })

    test("a plugin's provider source comes and goes with it, and the composition root's stays (§3)", async () => {
      const core = await coreFor(project(), { bundled: true, providers: [providerSource()] })
      await core.load()

      // One table, written by the plugin host: the seeded source and the ones the bundled plugins
      // register.
      expect(Object.keys(core.plugins.registrations().providers).sort()).toEqual([
        "acp",
        "claude",
        "test-source",
      ])
      const listed = await core.commands.handle("providers.list", {}, STUB_CLIENT)
      expect((listed.payload as { providers: Provider[] }).providers.map((row) => row.id)).toContain(
        "claude",
      )

      core.plugins.unloadAll()

      // Unloading takes only what the plugin registered; the composition root's own source is nobody's
      // to drop, and a duck still resolves its engine provider after it (§2, §3).
      expect(Object.keys(core.plugins.registrations().providers)).toEqual(["test-source"])
    })

    test("two rooms saving one file from the same base have exactly one winner", async () => {
      const folder = project()
      const core = await coreFor(folder)
      const root = join(folder.root, "source")
      mkdirSync(root)
      const path = join(root, "score.ts")
      writeFileSync(path, "before")
      const rooms = await Promise.all(["left", "right"].map(async (name) => {
        const room = await core.rooms.create({ name })
        await core.commands.handle("workspace.open", { path: root, roomId: room.id }, STUB_CLIENT)
        return room
      }))
      const results = await Promise.allSettled(rooms.map(({ id, name }) =>
        core.commands.handle("file.write", { roomId: id, path, expected: "before", text: name }, STUB_CLIENT),
      ))
      const winner = results.findIndex((result) => result.status === "fulfilled")
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
      expect(results[1 - winner]).toMatchObject({
        status: "rejected",
        reason: expect.objectContaining({ message: expect.stringContaining("Changed on disk") }),
      })
      expect(readFileSync(path, "utf8")).toBe(rooms[winner]!.name)
    })

    for (const source of ["workspace", "watch entry"]) {
      test.each([1, 2])(`file.write cannot regain a removed ${source} during scope read %i`, async (lookup) => {
        const folder = project()
        const core = await coreFor(folder)
        const { id: roomId } = await core.rooms.create({ name: "source" })
        const root = join(folder.root, "work")
        const path = join(root, "score.ts")
        mkdirSync(root)
        writeFileSync(path, "before")

        const fallback = join(root, "*")
        const entries = [join(root, "*.ts"), fallback]
        const watch = (paths: string[]) => core.watch.setList({ roomId, paths })
        await watch(source === "workspace" ? [root] : entries)
        const link = source === "workspace"
          ? await core.commands.handle("workspace.open", { roomId, path: root }, STUB_CLIENT)
          : undefined

        // Change the grant between capturing a scope snapshot and returning it.
        // Both the old and the final scope grant access, as does the fallback in between.
        const scope = core.watch.scope
        let reads = 0
        core.watch.scope = async (id) => {
          const snapshot = await scope(id)
          if (id === roomId && ++reads === lookup) {
            if (link) {
              const change = (attached: boolean) => core.commands.handle(
                "workspace.change",
                { kind: "link", id: (link.payload as Workspace).id, roomId, attached },
                STUB_CLIENT,
              )
              await change(false)
              await change(true)
            } else {
              await watch([fallback])
              await watch(entries)
            }
          }
          return snapshot
        }

        const write = () => core.commands.handle(
          "file.write", { roomId, path, expected: "before", text: "after" }, STUB_CLIENT,
        )
        await expect(write()).rejects.toThrow("no longer shared")
        expect(readFileSync(path, "utf8")).toBe("before")
        await write()
        expect(readFileSync(path, "utf8")).toBe("after")
      })
    }

    test("a workspace is reusable and channel access is independent of watching", async () => {
      const folder = project()
      const core = await coreFor(folder)
      const left = await core.rooms.create({ name: "left" })
      const right = await core.rooms.create({ name: "right" })
      const root = join(folder.root, "source")
      mkdirSync(join(root, "nested"), { recursive: true })
      const path = join(root, "main.cpp")
      writeFileSync(path, "v1")
      const call = async (name: string, data: unknown) =>
        (await core.commands.handle(name, data, STUB_CLIENT)).payload
      const chosen = { roomId: left.id, path: root }
      const ws = await call("workspace.open", chosen) as Workspace
      expect(ws.channels).toEqual([{ roomId: left.id, watches: [], grants: [] }])
      expect((await core.watch.lists())[0]?.watch.paths).toEqual([])
      expect(await call("workspace.browse", { path: root })).toMatchObject({
        entries: [{ path: "nested", kind: "dir" }],
      })
      expect(await call("workspace.browse", chosen)).toMatchObject({
        entries: [{ path: "nested", kind: "dir" }, { path: "main.cpp", kind: "file" }],
      })
      expect(await call("file.read", { roomId: left.id, path })).toMatchObject({ text: "v1" })
      await expect(call("file.read", { roomId: right.id, path })).rejects.toThrow()
      await expect(call("file.read", { path })).rejects.toThrow()
      await expect(call("workspace.browse", { roomId: right.id, path: root })).rejects.toThrow()
      await call("file.write", { roomId: left.id, path, expected: "v1", text: "v2" })
      expect((await core.watch.lists())[0]?.workspaces?.[0]?.watches.map((mark) => mark.path)).toEqual([])
      const other = await call("workspace.open", { path: root, roomId: right.id }) as Workspace
      expect(other.id).toEqual(ws.id)
      const change = { kind: "watch", id: ws.id, roomId: left.id, path, enabled: true }
      await call("workspace.change", change)
      const lists = await core.watch.lists()
      expect(lists.find((l) => l.roomId === left.id)?.workspaces?.[0]?.watches.map((mark) => mark.path)).toEqual([path])
      expect(lists.find((l) => l.roomId === right.id)?.workspaces?.[0]?.watches.map((mark) => mark.path)).toEqual([])
      expect((await core.roomLog.messages(left.id))).toHaveLength(0)
      await call("workspace.change", { ...change, enabled: false })
      expect(await call("file.read", { roomId: left.id, path })).toMatchObject({ text: "v2" })
      await call("workspace.change", { kind: "link", id: ws.id, roomId: left.id, attached: false })
      await expect(call("file.write", { roomId: left.id, path, text: "no" })).rejects.toThrow()
      expect(await call("file.read", { roomId: right.id, path })).toMatchObject({ text: "v2" })
      expect(await call("workspace.list", {})).toMatchObject({ folders: [{ id: ws.id }] })
    })

    test("two workspaces and a loose file can share a chat without granting the file's siblings", async () => {
      const projectDir = project()
      const core = await coreFor(projectDir)
      const { id: roomId } = await core.rooms.create({ name: "projects" })
      const call = async (name: string, data: object) =>
        (await core.commands.handle(name, { roomId, ...data }, STUB_CLIENT)).payload
      const first = join(projectDir.root, "first")
      const second = join(projectDir.root, "second")
      const file = join(projectDir.root, "extra[1].zig")
      const other = join(projectDir.root, "extra1.zig")
      mkdirSync(first)
      mkdirSync(second)
      writeFileSync(file, "original")
      writeFileSync(other, "private")
      const [, , attached] = await Promise.all([
        call("workspace.open", { path: first }), call("workspace.open", { path: second }),
        call("workspace.open", { kind: "file", path: file }),
      ]) as Workspace[]
      expect((await core.watch.scope(roomId)).workspaces).toHaveLength(3)
      expect(roomRules(await core.watch.lists())[0]?.rules.folders.size).toBe(0)
      expect(await call("file.read", { path: file })).toMatchObject({ text: "original" })
      await call("file.write", { path: file, text: "saved", expected: "original" })
      await expect(call("file.read", { path: other })).rejects.toThrow()
      await expect(call("file.write", { path: other, text: "no" })).rejects.toThrow()
      await expect(call("workspace.browse", { path: projectDir.root })).rejects.toThrow()
      expect(readFileSync(other, "utf8")).toBe("private")
      await call("workspace.change", { kind: "watch", id: attached!.id, path: file, enabled: true })
      const rules = roomRules(await core.watch.lists())[0]!.rules
      expect(rules.folders.get(projectDir.root)).toBe(false)
      expect(rules.matches(file)).toBe(true)
      expect(rules.matches(other)).toBe(false)
      expect((await core.watch.tree(roomId)).entries[0]).toMatchObject({ path: file, total: 1, kind: "file" })
      await call("workspace.change", { kind: "link", id: attached!.id, attached: false })
      await expect(call("file.read", { path: file })).rejects.toThrow()
      expect(readFileSync(file, "utf8")).toBe("saved")
    })

    test("a recursive workspace watch starts at the chosen directory and honors exceptions", async () => {
      const projectDir = project()
      const core = await coreFor(projectDir)
      const { id: roomId } = await core.rooms.create({ name: "filters" })
      const root = join(projectDir.root, "project")
      const src = join(root, "src")
      const generated = join(src, "generated")
      const file = join(src, "skip.rs")
      mkdirSync(generated, { recursive: true })
      writeFileSync(file, "ignored")
      const call = async (name: string, data: object) =>
        (await core.commands.handle(name, { roomId, ...data }, STUB_CLIENT)).payload
      const broad = join(root, "**")
      await call("watch.set", { paths: [broad] })
      const { id } = await call("workspace.open", { path: root }) as Workspace
      const toggle = (path: string, enabled: boolean) => call("workspace.change", { id, kind: "watch", path, enabled })
      const active = async () => roomRules(await core.watch.lists())[0]!.rules
      expect((await active()).folders.size).toBe(0)
      expect((await core.watch.tree(roomId)).entries).toMatchObject([{ path: broad, paused: true, total: 0 }])
      await expect(call("watch.set", { paths: [broad, src] })).rejects.toThrow("individual workspace")
      await toggle(src, true)
      await Promise.all([toggle(file, false), toggle(generated, false)])
      const rules = await active()
      expect([...rules.folders]).toEqual([[src, true]])
      expect(rules.matches(join(root, "unrelated.cpp"))).toBe(false)
      expect(rules.matches(join(src, "nested", "future.cpp"))).toBe(true)
      expect(rules.matches(join(generated, "future.cpp"))).toBe(false)
      expect(rules.matches(join(src, ".env"))).toBe(false)
      expect(rules.matches(file)).toBe(false)

      // Clear a deleted exclusion without enabling a missing folder or resetting the parent.
      await call("workspace.remove", { path: generated })
      expect((await core.watch.tree(roomId)).entries).toContainEqual(expect.objectContaining({
        path: generated, missing: true, excluded: true,
      }))
      await expect(toggle(generated, true)).rejects.toThrow("existing file or folder")
      await call("workspace.change", { id, kind: "watch", path: generated, enabled: null })
      expect((await active()).matches(join(generated, "future.cpp"))).toBe(true)
      expect((await active()).matches(file)).toBe(false)
      await toggle(file, true)
      expect((await active()).matches(file)).toBe(true)
      await toggle(src, false)
      expect((await active()).folders.size).toBe(0)
      await toggle(root, true)
      expect((await active()).matches(file)).toBe(true)
      await toggle(root, false)
      expect((await active()).matches(file)).toBe(false)
      await call("workspace.change", { kind: "link", id, attached: false })
      expect((await active()).matches(file)).toBe(true)
    })

    test("workspace moves retain marks and cannot overwrite siblings or follow links", async () => {
      const folder = project()
      const core = await coreFor(folder)
      const { id: roomId } = await core.rooms.create({ name: "move" })
      const root = join(folder.root, "project")
      mkdirSync(root)
      const call = async (name: string, data: object) =>
        (await core.commands.handle(name, { roomId, ...data }, STUB_CLIENT)).payload
      const { id } = await call("workspace.open", { path: root }) as Workspace
      const path = join(root, "new.rs")
      const dir = join(root, "src")
      const to = join(dir, "main.rs")
      await call("workspace.mkdir", { path: dir })
      await call("file.write", { path, text: "fn main() {}", expected: null })
      await call("workspace.change", { kind: "watch", id, path, enabled: true })
      await call("workspace.move", { path, to })
      expect((await core.watch.lists())[0]?.workspaces?.[0]?.watches.map((mark) => mark.path)).toEqual([to])
      await call("file.write", { path, text: "keep", expected: null })
      await expect(call("workspace.move", { path: to, to: path })).rejects.toThrow("already exists")
      expect(readFileSync(path, "utf8")).toBe("keep")
      await expect(call("workspace.remove", { path: dir })).rejects.toThrow()
      await expect(call("workspace.remove", { path: root })).rejects.toThrow()
      await call("workspace.change", { kind: "watch", id, path: dir, enabled: true })
      expect((await core.watch.scope(roomId)).workspaces?.[0]?.watches).toEqual([
        { path: dir, kind: "dir", enabled: true },
      ])
      const escape = join(root, "elsewhere")
      symlinkSync(folder.root, escape)
      await expect(call("file.write", { path: join(escape, "leak"), text: "no" })).rejects.toThrow()
      await expect(call("workspace.browse", { path: escape })).rejects.toThrow()
      await expect(call("workspace.open", { path: core.paths.dataDir })).rejects.toThrow()
      await call("workspace.remove", { path: to })
      await call("workspace.remove", { path: dir })
      expect(existsSync(dir)).toBe(false)
    })

    test("saved workspace files retain their existing chat, grant and notification choices", async () => {
      const folder = project()
      const core = await coreFor(folder)
      await core.load()
      const { spec } = await core.registry.save(duckSpec({ id: "tutor" }))
      const { id: roomId } = await core.rooms.create({ name: "test", duckIds: [spec.id] })
      const grant = { duckId: spec.id, access: "read", context: true, wake: false }
      const path = join(folder.root, "main.c")
      writeFileSync(path, "first")
      const original = { folders: [{
        id: "old", root: folder.root, name: "source",
        channels: [{ roomId, files: ["main.c"], notify: false, grants: [grant] }],
      }] }
      await core.documents.write([{ kind: "workspaces", id: WORKSPACE_LIBRARY, body: original }])
      const call = async (name: string, payload: object) =>
        (await core.commands.handle(name, payload, STUB_CLIENT)).payload
      const selected = { kind: "file", path: "main.c", enabled: true }
      expect(await call("workspace.list", {})).toMatchObject({
        folders: [{ kind: "dir", channels: [{ roomId, grants: [grant], watches: [{ ...selected, quiet: true }] }] }],
      })
      expect((await core.documents.read("workspaces", WORKSPACE_LIBRARY))?.body).toEqual(original)
      expect((await core.services.workspaces?.forDuck(roomId, spec.id))?.[0]?.root).toBe(folder.root)
      expect(await core.watch.openCard({ roomId, path, at: 1 })).toBe("")
      const change = (at: number) => core.watch.settleCard({
        kind: "change", roomId, at, part: { type: "text", text: "saved" },
        change: { id: "change-" + at, path, roomId, hash: "h", at, diff: "+first" },
      })
      await change(1)
      expect(await core.watch.changes(roomId)).toHaveLength(1)
      expect(await core.roomLog.messages(roomId)).toHaveLength(0)
      await call("workspace.change", { kind: "watch", roomId, id: "old", path, enabled: true })
      const saved = (await core.documents.read("workspaces", WORKSPACE_LIBRARY))?.body
      expect(saved).toMatchObject({
        folders: [{ kind: "dir", channels: [{ roomId, watches: [selected], grants: [grant] }] }],
      })
      await change(2)
      expect(await core.roomLog.messages(roomId)).toHaveLength(1)
    })

    test("a watch posts a change in its channel while context and wake stay opt-in", async () => {
      const folder = project()
      const engine = scriptedEngine()
      const core = await coreFor(folder, { engine })
      await core.load()
      const { spec } = await core.registry.save(duckSpec({ id: "tutor", caresAbout: ["**"] }))
      const { id: roomId } = await core.rooms.create({ name: "test", duckIds: [spec.id] })
      const call = async (name: string, data: object) =>
        (await core.commands.handle(name, { roomId, ...data }, STUB_CLIENT)).payload
      const { id } = await call("workspace.open", { path: folder.root }) as Workspace
      const path = join(folder.root, "main.c")
      writeFileSync(path, "saved-secret")
      await call("workspace.change", { id, kind: "watch", path, enabled: true })
      await core.watch.saveState(roomId, { files: [{ path, size: 12, hash: "h", content: "saved-secret" }] })
      const save = (at: number) => core.watch.settleCard({
        kind: "change", roomId, at,
        change: { id: "change-" + at, path, roomId, hash: "h", at, diff: "+saved-secret" },
        part: { type: "text", text: "saved a file" },
      })
      await save(1)
      expect(engine.turns).toHaveLength(0)
      expect(await core.roomLog.messages(roomId)).toHaveLength(1)
      expect(await core.watch.changes(roomId)).toHaveLength(1)
      const message = await core.roomLog.append({
        roomId, author: "you", parts: [{ type: "text", text: "question" }], unreadMarks: [],
      })
      await core.wake({ kind: "message", roomId, id: "msg1", message })
      expect(engine.turns[0]?.input).not.toContain("saved-secret")
      const grant = { access: "read", context: true, wake: false, duckId: spec.id }
      await call("workspace.change", { id, kind: "grant", grant })
      await core.wake({ kind: "message", roomId, id: "msg2", message })
      expect(engine.turns[1]?.input).toContain("saved-secret")
      await call("workspace.change", { id, kind: "grant", grant: { ...grant, wake: true } })
      await save(3)
      expect(engine.turns[2]?.input).toContain("saved-secret")
      await call("workspace.change", { id, kind: "grant", grant: { ...grant, context: false, wake: true } })
      await save(4)
      expect(engine.turns[3]?.input).toContain("main.c")
      expect(engine.turns[3]?.input).not.toContain("saved-secret")
      await expect(call("replay.run", { duckId: spec.id, changeId: "change-3" })).rejects.toThrow("current permissions")
      await core.commands.handle("room.roster.remove", { roomId, duckId: spec.id }, STUB_CLIENT)
      await core.commands.handle("room.roster.add", { roomId, duckId: spec.id }, STUB_CLIENT)
      expect(await core.services.workspaces?.forDuck(roomId, spec.id)).toEqual([])
    })

    test("file.write and file.read round-trip a file the room watches (§10)", async () => {
      const folder = project()
      const core = await coreFor(folder)
      const room = await core.rooms.create({ name: "the room" })
      await core.watch.setList({ roomId: room.id, paths: [folder.root] })
      const file = join(folder.root, "hello.txt")

      const writeResult = await core.commands.handle(
        "file.write",
        { roomId: room.id, path: file, text: "Hello World" },
        STUB_CLIENT,
      )
      expect(writeResult.handled).toBe(true)
      expect(writeResult.payload).toMatchObject({ path: file, bytes: 11 })

      const readResult = await core.commands.handle("file.read", { roomId: room.id, path: file }, STUB_CLIENT)
      expect(readResult.handled).toBe(true)
      expect(readResult.payload).toMatchObject({
        path: file,
        text: "Hello World",
        truncated: false,
      })
    })

    test("file.write refuses a path the room does not watch (§10)", async () => {
      const folder = project()
      const core = await coreFor(folder)

      await expect(
        core.commands.handle(
          "file.write",
          { roomId: "unconnected", path: join(folder.root, "outside.txt"), text: "no" },
          STUB_CLIENT,
        ),
      ).rejects.toThrow("is not watched here, so nothing reads or saves it")
      expect(existsSync(join(folder.root, "outside.txt"))).toBe(false)
    })

    test("routine.run executes a routine for a duck", async () => {
      const core = await coreFor(project())
      const spec = await core.registry.save(
        duckSpec({
          id: "rout",
          name: "Routine Duck",
          routines: [
            { id: "greet", name: "Greet", instruction: "Say hello", on: { kind: "message" } },
          ],
        }),
      )
      await core.rooms.create({ name: "Rout", duckIds: [spec.spec.id] })

      const answer = await core.commands.handle(
        "routine.run",
        { duckId: spec.spec.id, routineId: "greet" },
        STUB_CLIENT,
      )
      expect(answer.handled).toBe(true)
      expect(answer.payload).toBeNull()
    })

    test("routine.run with no room stays out of the duck's direct message, and runs there when it is named", async () => {
      const engine = scriptedEngine()
      const core = await coreFor(project(), { engine })
      await core.registry.save(duckSpec({
        id: "rout",
        routines: [{ id: "greet", name: "Greet", instruction: "Say hello", on: { kind: "message" } }],
      }))
      const direct = await core.rooms.openDirect({ duckId: "rout", name: "rout" })
      const run = (data: object) =>
        core.commands.handle("routine.run", { duckId: "rout", routineId: "greet", ...data }, STUB_CLIENT)

      await expect(run({})).rejects.toThrow(/no room found/)
      const channel = await core.rooms.create({ name: "Rout", duckIds: ["rout"] })
      await run({})
      await run({ roomId: direct.id })

      expect(engine.turns.map((turn) => turn.conversation)).toEqual([
        conversationFor(channel.id, "rout"), conversationFor(direct.id, "rout"),
      ])
    })

    test("surface.read throws for unknown surface", async () => {
      const core = await coreFor(project())
      await expect(
        core.commands.handle("surface.read", { surfaceId: "unknown" }, STUB_CLIENT),
      ).rejects.toThrow(/not found/)
    })

    test("prompt.resolve throws for unknown duck", async () => {
      const core = await coreFor(project())
      await expect(
        core.commands.handle("prompt.resolve", { duckId: "unknown" }, STUB_CLIENT),
      ).rejects.toThrow(/not found/)
    })
  })
})

/** A core whose ducks are these, one room holding them all, and what a picture test does with it. */
async function picturesIn(ducks: Parameters<typeof duckSpec>[0][], options: CoreForOptions = {}) {
  const engine = options.engine ?? scriptedEngine()
  const core = await coreFor(project(), { ...options, engine })
  await core.load()
  await Promise.all(ducks.map((duck) => core.registry.save(duckSpec(duck))))
  const { id: roomId } = await core.rooms.create({ name: "pictures", duckIds: ducks.map((duck) => duck!.id!) })
  const command = async (name: string, payload: object) =>
    (await core.commands.handle(name, { roomId, ...payload }, STUB_CLIENT)).payload
  const attach = async (size?: number, name = "shot.png") => {
    const { id } = await command("picture.add", { data: pictureBytes(size).toString("base64") }) as { id: string }
    return { kind: "picture" as const, id, name }
  }
  const post = async (text: string, refs: object[], payload: object = {}) => {
    const receipt = await command("message.post", { text, refs, sendId: crypto.randomUUID(), logEpoch: 0, ...payload })
    await core.idle()
    return receipt
  }
  /** What each turn of one duck was given: its text, and the names of its pictures. */
  const given = (duckId: string, room = roomId) => engine.turns
    .filter(({ conversation }) => conversation === conversationFor(room, duckId))
    .map(({ input, pictures }) => [input, pictures.map(({ name }) => name)])
  const folder = join(core.paths.pictures, roomId)
  const files = () => existsSync(folder) ? readdirSync(folder).filter((name) => name !== "unposted") : []
  return { core, engine, roomId, command, attach, post, given, files, folder }
}

describe("the pictures of a message", () => {
  test("are kept with the message, read back whole, and pinned once for a retried post", async () => {
    const { core, roomId, command, attach, post, files } = await picturesIn([])
    const picture = await attach(5000)
    await expect(command("picture.read", { id: picture.id })).rejects.toMatchObject({ code: "missing" })
    const sendId = crypto.randomUUID()

    const receipt = await post("look", [picture], { sendId })

    expect(await post("look", [picture], { sendId })).toEqual(receipt)
    const messages = await core.roomLog.messages(roomId)
    expect(messages.map(({ refs }) => refs)).toEqual([[{ ...picture, mediaType: "image/png" }]])
    expect(files()).toEqual([picture.id])
    expect(await command("picture.read", { id: picture.id })).toEqual({
      mediaType: "image/png", data: pictureBytes(5000).toString("base64"),
    })
    await expect(post("look", [await attach()], { sendId })).rejects.toMatchObject({ code: "conflict" })
  })

  test("keep their place among the other refs", async () => {
    const { core, roomId, attach, post } = await picturesIn([{ id: "a" }])
    const [first, second] = [await attach(), await attach()]
    const refs = [first, { kind: "duck", id: "a" }, second, { kind: "file", id: "src/a.ts" }]
    await post("look", refs)
    const [message] = await core.roomLog.messages(roomId)
    expect(message?.refs?.map(({ id }) => id)).toEqual(refs.map(({ id }) => id))
  })

  test("from another room, or too large together, refuse the post", async () => {
    const { core, roomId, attach, post, files } = await picturesIn([])
    const picture = await attach()
    const other = await core.rooms.create({ name: "other" })
    await expect(post("look", [picture], { roomId: other.id })).rejects.toMatchObject({ code: "stale" })
    const large = await Promise.all([1, 2, 3].map(() => attach(MAX_PICTURE_BYTES)))
    await expect(post("look", large)).rejects.toMatchObject({ code: "too_large" })
    expect(await core.roomLog.messages(roomId)).toEqual([])
    expect(files()).toEqual([])
  })

  test("go with a cleared chat, while a draft's upload and the next post keep theirs", async () => {
    const { command, attach, post, files } = await picturesIn([])
    await post("look", [await attach(), await attach()])
    const draft = await attach()
    expect(files()).toHaveLength(2)

    await command("room.clear", {})
    await post("again", [draft], { logEpoch: 1 })

    expect(files()).toEqual([draft.id])
  })

  test("go with a deleted chat, and a chat that is gone takes none", async () => {
    const { command, attach, post, folder } = await picturesIn([])
    await post("look", [await attach()])
    await attach()

    await command("room.delete", {})

    expect(existsSync(folder)).toBe(false)
    await expect(attach()).rejects.toMatchObject({ code: "invalid" })
    await expect(command("picture.read", { id: "pic_00000000-0000-4000-8000-000000000001.png" }))
      .rejects.toMatchObject({ code: "invalid" })
  })

  test("a snapshot says they can be kept", async () => {
    const { core } = await picturesIn([])
    const socket = testSocket()
    core.clients.attach(socket).receive(JSON.stringify({ v: 1, type: "auth", payload: { token: "minted-at-launch" } }))
    await waitFor(() => socket.frames.length === 1, "the snapshot")
    expect(payloadOf(socket.frames[0], "snapshot").pictures).toBe(true)
  })

  test("reach every duck that reads the message, and a blind one only when it is named", async () => {
    const { attach, post, given } = await picturesIn([
      { id: "reader" }, { id: "listener", name: "Listener", blind: true },
    ])
    const picture = await attach()
    await post("why?", [picture])
    await post("@Listener why?", [picture])

    expect(given("reader")).toEqual([
      ["why?\n[picture: shot.png]", ["shot.png"]], ["@Listener why?\n[picture: shot.png]", ["shot.png"]],
    ])
    expect(given("listener")).toEqual([["@Listener why?\n[picture: shot.png]", ["shot.png"]]])
  })

  test("reach the engine byte for byte, also when a wake hook replaced the words", async () => {
    const { core, engine, attach, post } = await picturesIn([{ id: "a" }])
    const heard: string[] = []
    core.hooks.register({
      hook: "duck.wake", handler: ({ input }) => { heard.push(input); return { input: "replaced" } },
    }, "rewriter")
    const picture = await attach(900)
    await post("why?", [picture])

    expect(heard).toEqual(["why?\n[picture: shot.png]"])
    expect(engine.turns.map(({ input, pictures }) => ({ input, pictures }))).toEqual([{
      input: "replaced",
      pictures: [{ id: picture.id, name: "shot.png", mediaType: "image/png", bytes: pictureBytes(900) }],
    }])
  })

  test("go with a private turn, whose digest names the ones before", async () => {
    const engine = scriptedEngine()
    const transient = scriptedEngine()
    engine.transient = async () => Object.assign(transient, { async close() {} })
    const { core, roomId, attach, post } = await picturesIn([{ id: "a" }], { engine })
    await post("before", [await attach(64, "earlier.png")])
    const { signal } = new AbortController()
    core.services.messageContext!.register({
      reserve: async () => ({
        bind() {}, release() {},
        turn: () => ({ signal, async authorize() {}, instruction: async () => ({ text: "the selection" }), release() {} }),
      }),
    })
    await core.commands.handle("message.post", {
      roomId, text: "and this?", refs: [await attach()], sendId: crypto.randomUUID(), logEpoch: 0,
      contextId: "ctx", ticket: "ticket",
    }, { ...STUB_CLIENT, surface: "web", sender: { id: "window", transport: "web", signal, send() {} } })
    await core.idle()

    expect(transient.turns).toHaveLength(1)
    expect(transient.turns[0]?.input).toContain("you: before\n[picture: earlier.png]")
    expect(transient.turns[0]?.pictures.map(({ name }) => name)).toEqual(["shot.png"])
  })

  test("are not shown again to a duck another duck's answer woke", async () => {
    const { engine, roomId, attach, post, given } = await picturesIn([
      { id: "speaker", wakesDucks: true }, { id: "listener", name: "Listener", blind: true, wakesOnDucks: true },
    ])
    engine.say(conversationFor(roomId, "speaker"), "quoted speech")
    await post("why?", [await attach()])
    expect(given("speaker")).toEqual([["why?\n[picture: shot.png]", ["shot.png"]]])
    expect(given("listener")).toEqual([["Something happened in this room that matches your routines.", []]])
  })

  test("are shown to a duck the channel handed the message to, and to one a restart found waiting", async () => {
    const engine = scriptedEngine()
    const host = testHost()
    const { core, roomId, command, attach, post, given } = await picturesIn([{ id: "one", name: "one duck" }], {
      engine, host, bundled: true,
    })
    await command("room.settings.set", { settings: { agent: { enabled: true, rules: [], certainty: 0.6 } } })
    engine.park({
      conversationId: conversationFor(roomId, "channel"), callId: "call_h", name: "hand_off", args: { duckIds: ["one"] },
    })
    await post("who knows this?", [await attach()])
    const shown = ["who knows this?\n[picture: shot.png]", ["shot.png"]]
    expect(given("channel")).toEqual([shown])
    expect(given("one")).toEqual([shown])

    const [message] = await core.roomLog.messages(roomId)
    await core.deliveries.enqueue({
      roomId, duckId: "one", event: { kind: "message", id: message!.id },
      cause: "person", why: "waiting", lane: "manual", resumable: true, queue: "queued",
    })
    core.close()
    const second = await coreFor(folders.at(-1)!, { engine, host })
    await second.load()
    await second.idle()
    expect(given("one")).toEqual([shown, shown])
  })

  test("do not change who an opening @name reaches", async () => {
    const { command, attach, post, given } = await picturesIn(
      [{ id: "one", name: "one duck" }, { id: "two", name: "two duck" }], { bundled: true },
    )
    await command("room.settings.set", { settings: { agent: { enabled: true, rules: [], certainty: 0.6 } } })
    await post("@two duck look at this", [await attach(64, "@one duck.png")])
    expect(given("two")).toEqual([["@two duck look at this\n[picture: @one duck.png]", ["@one duck.png"]]])
    expect([...given("one"), ...given("channel")]).toEqual([])
  })

  test("whose file is gone leave the turn running with the name only", async () => {
    const { core, attach, post, given, folder } = await picturesIn([{ id: "a" }])
    const [kept, lost] = [await attach(64, "kept.png"), await attach(64, "lost.png")]
    core.hooks.register({ hook: "duck.wake", handler: () => { rmSync(join(folder, lost.id)); return {} } }, "remover")
    await post("look", [kept, lost])
    expect(given("a")).toEqual([["look\n[picture: kept.png]\n[picture: lost.png]", ["kept.png"]]])
  })

  test("are read once for a turn, whatever the provider makes it offer again", async () => {
    const engine = scriptedEngine()
    const { attach, post, given, folder } = await picturesIn([{ id: "a" }], { engine })
    const picture = await attach()
    const submit = engine.submit.bind(engine)
    engine.submit = async (...args) => {
      await submit(...args)
      rmSync(join(folder, picture.id), { force: true })
    }
    const live = engine.reader.live.bind(engine.reader)
    engine.reader.live = async (id) => ({
      ...await live(id),
      ...(engine.turns.length === 1 ? { failure: { reason: "model_error", detail: "503: try again" } } : {}),
    })
    await post("look", [picture])
    expect(given("a").map(([, pictures]) => pictures)).toEqual([["shot.png"], ["shot.png"]])
  })
})

/**
 * A provider that refuses one request and takes the next (a gateway's passing
 * 401, a rate limit, a 5xx) must not cost the person their duck's answer: the
 * same instruction is offered again under a fresh ref, and the room gets the
 * words the retry produced.
 */
describe("a provider error worth offering again", () => {
  test("is asked once more, and the turn still answers", async () => {
    const base = scriptedEngine()
    let submitted = 0
    const engine: ScriptedEngine = {
      ...base,
      async submit(conversationId, input, ref) {
        submitted += 1
        await base.submit(conversationId, input, ref)
      },
      reader: {
        ...base.reader,
        // The first run is answered with a retryable failure; every run after it is clean.
        async live() {
          return submitted === 1
            ? {
                text: "",
                calls: [],
                running: false,
                failure: { reason: "model_error", detail: "429 Too Many Requests" },
              }
            : { text: "", calls: [], running: false }
        },
      },
    }
    const core = await coreFor(project(), { engine })
    const spec = await core.registry.save(
      duckSpec({ id: "gateway", name: "Gateway Duck", driver: "model" }),
    )
    const room = await core.rooms.create({ name: "Hall", duckIds: [spec.spec.id] })

    await core.wake({
      kind: "call",
      id: "wake_1",
      roomId: room.id,
      duckId: spec.spec.id,
      input: "say what you were going to say",
    })

    // One refusal, one offer again, and the answer the retry wrote reaches the room.
    expect(submitted).toBe(2)
    const messages: Message[] = await core.roomLog.messages(room.id)
    expect(messages.find((message) => message.author === spec.spec.id)?.parts).toContainEqual({
      type: "text",
      text: "ok",
    })
  })
})

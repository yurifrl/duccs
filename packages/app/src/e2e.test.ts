import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import {
  type DocumentEnvelope,
  documentBodySchema,
  EVENT_PAYLOAD_SCHEMAS,
  SYSTEM_AUTHOR,
  WIRE_VERSION,
} from "@duck/contracts"

/**
 * The whole product, once (§1, CUJ 1): a child process starts the core on a
 * temp data folder with the engine's scripted provider, a browser-shaped client
 * talks to it over the socket the app uses, and a save becomes a card, an
 * unread mark and a duck's answer. Then the process is killed and started
 * again, because a room that survives a crash is the point of the store.
 */

const CHILD = resolve(import.meta.dir, "child.ts")
const REPO = resolve(import.meta.dir, "../..")

interface Frame {
  type: string
  id?: string
  ok?: boolean
  payload?: unknown
  error?: { code: string; message: string }
}

interface Ready {
  port: number
  token: string
  model: { provider: string; model: string }
}

interface ChildApp {
  proc: Bun.Subprocess<"ignore", "pipe", "pipe">
  ready: Ready
  url: string
  stop(): Promise<void>
}

function waitFor(ready: () => boolean, label: string, timeoutMs = 10_000): Promise<void> {
  return new Promise((done, fail) => {
    const started = Date.now()
    const tick = (): void => {
      if (ready()) {
        done()
        return
      }
      if (Date.now() - started > timeoutMs) {
        fail(new Error(`timed out waiting for ${label}`))
        return
      }
      setTimeout(tick, 20)
    }
    tick()
  })
}

/** Starts the app on one data folder and resolves once it says where it listens. */
async function spawnApp(dataDir: string): Promise<ChildApp> {
  const proc = Bun.spawn(["bun", CHILD, dataDir], {
    cwd: REPO,
    stdout: "pipe",
    stderr: "pipe",
  })
  let ready: Ready | undefined
  const decoder = new TextDecoder()
  let buffer = ""
  let stderr = ""

  void (async () => {
    const reader = proc.stdout.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      buffer += decoder.decode(value, { stream: true })
      let end = buffer.indexOf("\n")
      while (end >= 0) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 1)
        if (line.startsWith("duck-ready ")) ready = JSON.parse(line.slice("duck-ready ".length))
        end = buffer.indexOf("\n")
      }
    }
  })()
  void (async () => {
    const reader = proc.stderr.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      stderr += decoder.decode(value, { stream: true })
    }
  })()

  try {
    await waitFor(() => ready !== undefined, "the app to start", 30_000)
  } catch (error) {
    proc.kill(9)
    throw new Error(`${String(error)}; stderr: ${stderr}`)
  }
  if (ready === undefined) throw new Error("the app never printed where it listens")
  return {
    proc,
    ready,
    url: `http://127.0.0.1:${ready.port}/?token=${ready.token}`,
    async stop() {
      proc.kill("SIGTERM")
      await proc.exited
    },
  }
}

/** One socket, as the browser opens it (§11). */
class Client {
  readonly frames: Frame[] = []
  opened = false
  closedCode: number | undefined

  constructor(readonly socket: WebSocket) {
    socket.onmessage = (event) => {
      this.frames.push(JSON.parse(String(event.data)) as Frame)
    }
    socket.onopen = () => {
      this.opened = true
    }
    socket.onclose = (event) => {
      this.closedCode = event.code
    }
  }

  static async open(port: number): Promise<Client> {
    const client = new Client(new WebSocket(`ws://127.0.0.1:${port}/ws`))
    await waitFor(() => client.opened || client.closedCode !== undefined, "the socket")
    return client
  }

  send(type: string, payload: unknown, id?: string): void {
    const frame = { v: WIRE_VERSION, type, payload, ...(id === undefined ? {} : { id }) }
    this.socket.send(JSON.stringify(frame))
  }

  snapshot(): { documents?: { kind: string; id: string; body: unknown }[] } | undefined {
    return this.frames.find((frame) => frame.type === "snapshot")?.payload as never
  }

  async request(id: string, type: string, payload: unknown): Promise<Frame> {
    this.send(type, payload, id)
    await waitFor(
      () => this.frames.some((frame) => frame.type === "reply" && frame.id === id),
      `the reply to ${type}`,
    )
    const reply = this.frames.find((frame) => frame.type === "reply" && frame.id === id)
    if (reply === undefined) throw new Error(`no reply to ${type}`)
    return reply
  }

  close(): void {
    this.socket.close()
  }
}

/** The document changes one patch frame carries, read at the wire's own boundary (§11). */
function changesIn(frame: Frame): readonly DocumentEnvelope[] {
  if (frame.type !== "patch") return []
  const payload = EVENT_PAYLOAD_SCHEMAS.patch.safeParse(frame.payload)
  return payload.success ? payload.data.changes : []
}

/** Every part of every message the patches carried in a room's log (§4, §6). */
function partsIn(frames: readonly Frame[]): { type: string; text?: string }[] {
  const parts: { type: string; text?: string }[] = []
  for (const frame of frames) {
    for (const change of changesIn(frame)) {
      if (change.kind !== "room-log-segment") continue
      const body = documentBodySchema(change.kind).safeParse(change.body)
      if (!body.success) continue
      for (const message of body.data.messages) {
        for (const part of message.parts) {
          const text = "text" in part ? part.text : undefined
          parts.push(text === undefined ? { type: part.type } : { type: part.type, text })
        }
      }
    }
  }
  return parts
}

/** Every message the patches carried, id-deduped, with its author (§4, §11). */
function messagesIn(
  frames: readonly Frame[],
): { id: string; author: string; parts: { type: string }[] }[] {
  const byId = new Map<string, { id: string; author: string; parts: { type: string }[] }>()
  for (const frame of frames) {
    for (const change of changesIn(frame)) {
      if (change.kind !== "room-log-segment") continue
      const body = documentBodySchema(change.kind).safeParse(change.body)
      if (!body.success) continue
      for (const message of body.data.messages) {
        byId.set(message.id, {
          id: message.id,
          author: message.author,
          parts: message.parts.map((part) => ({ type: part.type })),
        })
      }
    }
  }
  return [...byId.values()]
}

const dataDir = mkdtempSync(join(tmpdir(), "duck-e2e-"))
const watched = mkdtempSync(join(tmpdir(), "duck-e2e-tree-"))
const children: ChildApp[] = []
let app: ChildApp
let client: Client
let roomId = ""
let cardMs = 0

const SPEC = {
  id: "ada",
  name: "Ada",
  title: "Ada",
  description: "Notes a save in one line.",
  color: "#3b6ea5",
  origin: "custom",
  instructions: "Nudge, never answer. One line per save.",
  blind: false,
  skills: [],
  capabilities: [],
  wakesOnDucks: true,
  caresAbout: ["**/*"],
  routines: [],
  tabs: { names: {} },
  limits: {
    maxTurns: 3,
    duckCallDepth: 1,
    turnTimeoutMs: 30_000,
    budgetUsd: 1,
    compaction: { reserveTokens: 0, keepRecentTokens: 0 },
  },
}

afterAll(async () => {
  client?.close()
  for (const child of children) await child.stop()
  rmSync(dataDir, { recursive: true, force: true })
  rmSync(watched, { recursive: true, force: true })
})

describe("the app end to end", () => {
  test("a wrong token is refused and a right one gets the snapshot", async () => {
    app = await spawnApp(dataDir)
    children.push(app)

    const refused = await Client.open(app.ready.port)
    refused.send("auth", { token: "wrong-token" })
    await waitFor(() => refused.closedCode !== undefined, "the socket to be closed")
    expect(refused.closedCode).toBe(1008)
    expect(refused.snapshot()).toBeUndefined()

    client = await Client.open(app.ready.port)
    client.send("auth", { token: app.ready.token })
    await waitFor(() => client.snapshot() !== undefined, "the snapshot")
    // The snapshot names no folder: the app keeps one data folder per user, and the
    // client reads the ducks the host registered (§1, §11).
    const kinds = client.snapshot()?.documents?.map((document) => document.kind) ?? []
    expect(kinds).toContain("duck-spec")
  }, 40_000)

  test("a save becomes a card, an unread mark and a duck's answer", async () => {
    const saved = await client.request("save", "duck.save", { duckId: SPEC.id, spec: SPEC, expectedVersion: 0 })
    expect(saved).toMatchObject({ ok: true })

    const created = await client.request("room", "room.create", {
      name: "Dry run",
      duckIds: [SPEC.id],
    })
    expect(created.ok).toBe(true)
    roomId = (created.payload as { id: string }).id
    expect(roomId.length).toBeGreaterThan(0)

    const watch = await client.request("watch", "watch.set", {
      roomId,
      paths: [join(watched, "**")],
    })
    expect(watch).toMatchObject({ ok: true })

    mkdirSync(join(watched, "notes"), { recursive: true })
    const startedAt = Date.now()
    writeFileSync(join(watched, "notes", "a.txt"), "first line\n")

    await waitFor(
      () => partsIn(client.frames).some((part) => part.type === "data-edit"),
      "the edit card",
      20_000,
    )
    cardMs = Date.now() - startedAt

    // One card per save, and the system says it: no second "No change record" message (§4).
    await waitFor(() => messagesIn(client.frames).length > 0, "the card message")
    const cards = messagesIn(client.frames).filter((message) =>
      message.parts.some((part) => part.type === "data-edit"),
    )
    expect(cards).toHaveLength(1)
    expect(cards[0]?.author).toBe(SYSTEM_AUTHOR)
    const warnings = messagesIn(client.frames).filter((message) =>
      message.parts.some((part) => part.type === "data-warning"),
    )
    expect(warnings).toHaveLength(0)

    // The card marks the channel's files tab unread in the commit that posts it (§4 step 6, §6).
    await waitFor(
      () =>
        client.frames.some((frame) => changesIn(frame).some((change) => change.kind === "unread")),
      "the unread mark",
      20_000,
    )

    await waitFor(
      () =>
        partsIn(client.frames).some(
          (part) => part.type === "text" && part.text === "Noted: the file changed.",
        ),
      "the duck's answer",
      20_000,
    )

    // Whole stack, save to card: the number the report carries.
    process.stdout.write(`save-to-card: ${cardMs} ms\n`)
    expect(cardMs).toBeLessThan(10_000)
  }, 60_000)

  test("two windows merge membership and layout, but cannot claim the same grant version", async () => {
    const other = await Client.open(app.ready.port)
    try {
      other.send("auth", { token: app.ready.token })
      await waitFor(() => other.snapshot() !== undefined, "the second window")
      const layout = {
        schema: 1, activeGroup: "work", collapsed: ["sidebar"],
        groups: [{ id: "work", panels: ["files", "chat"], active: "files", edge: "center", size: 1, order: 0 }],
      }
      const saveLayout = { roomId, expectedRevision: 0, layout }
      const [red, green, arranged] = await Promise.all([
        client.request("red", "room.roster.add", { roomId, duckId: "red" }),
        other.request("green", "room.roster.add", { roomId, duckId: "green" }),
        client.request("layout", "room.layout.set", saveLayout),
      ])
      expect([red.ok, green.ok, arranged.ok]).toEqual([true, true, true])
      expect(arranged.payload).toEqual({ revision: 1 })
      expect(await other.request("stale-layout", "room.layout.set", saveLayout))
        .toMatchObject({ ok: false, error: { code: "stale" } })

      const edit = (name: string) => ({
        duckId: SPEC.id,
        expectedVersion: 1,
        spec: {
          ...SPEC, name,
          capabilities: [{ id: "canvas", config: { renderer: "openui", titles: { openui: name } } }],
        },
      })
      const edits = await Promise.all([
        client.request("first-edit", "duck.save", edit("red")),
        other.request("other-edit", "duck.save", edit("green")),
      ])
      expect(edits.map(reply => reply.ok ? "saved" : reply.error?.code).sort()).toEqual(["saved", "stale"])
      const winner = edit(edits[0].ok ? "red" : "green")
      expect(await other.request("read-winner", "duck.export", { duckId: SPEC.id }))
        .toMatchObject({ ok: true, payload: { spec: winner.spec } })
      expect(await other.request("stale-rollback", "duck.rollback", {
        duckId: SPEC.id, version: 1, expectedVersion: 1,
      })).toMatchObject({ ok: false, error: { code: "stale" } })
    } finally {
      other.close()
    }
  }, 20_000)

  test("a second process on the same data folder is refused", async () => {
    const second = Bun.spawn(["bun", CHILD, dataDir], {
      cwd: REPO,
      stdout: "pipe",
      stderr: "pipe",
    })
    const code = await second.exited
    expect(code).not.toBe(0)
    second.kill(9)
  }, 40_000)

  test("after kill -9 the room and its messages are still there", async () => {
    app.proc.kill(9)
    await app.proc.exited
    client.close()

    const restarted = await spawnApp(dataDir)
    children.push(restarted)
    app = restarted

    const again = await Client.open(restarted.ready.port)
    again.send("auth", { token: restarted.ready.token })
    await waitFor(() => again.snapshot() !== undefined, "the snapshot")

    const documents = again.snapshot()?.documents ?? []
    const room = documents.find((document) => document.kind === "room" && document.id === roomId)
    expect(room?.body).toMatchObject({
      duckIds: expect.arrayContaining([SPEC.id, "red", "green"]),
      layout: { revision: 1, activeGroup: "work", collapsed: ["sidebar"] },
    })
    const specs = documents.filter((document) => document.kind === "duck-spec")
    const live = specs.find((document) => document.id === SPEC.id)
    expect(live).toMatchObject({ version: 2 })
    expect(specs.find((doc) => doc.id === SPEC.id + "@2")?.body).toEqual(live?.body)
    expect(specs.find((doc) => doc.id === SPEC.id + "@1")?.body).toMatchObject({ name: SPEC.name })
    expect(specs.some((doc) => doc.id === SPEC.id + "@3")).toBe(false)

    const cards = documents
      .filter((document) => document.kind === "room-log-segment")
      .flatMap(
        (document) =>
          (document.body as { messages?: { parts?: { type: string }[] }[] }).messages ?? [],
      )
      .flatMap((message) => message.parts ?? [])
      .filter((part) => part.type === "data-edit")
    expect(cards.length).toBeGreaterThan(0)
    again.close()
  }, 60_000)
})

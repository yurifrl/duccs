import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux"

import {
  type CommandPayloads, type CommandReplies, type OperationName,
  DuckDefinitionSchema, duckFromDefinition, libraryPath, memorySecrets,
} from "@duck/contracts"
import { createCore, createLogger } from "@duck/core"
import { createEngine, engineProviders, openPostgresStorage } from "@duck/engine-pi"
import { postgresFixture, scripted } from "@duck/engine-pi/testing"

const database = process.env.DUCC_TEST_POSTGRES_URL

function unexpectedPage(): never {
  throw new Error("The file library must not publish a host page")
}

/** Production composition without a desktop, plugin discovery, paths or external model calls. */
async function start(url: string) {
  const storage = await openPostgresStorage(url)
  const { faux, models, model } = scripted()
  const engine = await createEngine({ storage, models })
  const token = crypto.randomUUID()
  const core = await createCore({
    storage, engine, bundled: [], token, appVersion: "1.0.0",
    log: createLogger({ sink() {} }),
    pages: { file: unexpectedPage, page: unexpectedPage, preview: unexpectedPage, publish: unexpectedPage },
    providers: [engineProviders(models)], secrets: memorySecrets(),
  })
  await core.load()
  await core.resume()

  async function command<K extends OperationName>(name: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]> {
    const result = await core.commands.handle(name, payload, { surface: "web", send() {}, async snapshot() {} })
    if (!result.handled) throw new Error(`Missing operation ${name}`)
    return result.payload as CommandReplies[K]
  }

  return {
    core, command, faux, model, token, host: storage.host,
    async stop() {
      core.close()
      await engine.close()
    },
  }
}

describe.skipIf(!database)("production core with Pi and PostgreSQL", () => {
  let fixture: Awaited<ReturnType<typeof postgresFixture>>
  let app: Awaited<ReturnType<typeof start>>

  beforeEach(async () => {
    fixture = await postgresFixture(database!)
    app = await start(fixture.url)
  })

  afterEach(async () => {
    try {
      await app?.stop()
    } finally {
      await fixture?.close()
    }
  })

  async function restart() {
    await app.stop()
    app = await start(fixture.url)
  }

  test("upgrades the original delivery schema without losing a saved draft on either restart", async () => {
    const { id: roomId } = await app.command("room.create", { name: "Before upgrade", duckIds: [] })
    const file = await app.command("library.create", { roomId, name: "notes.md" })
    const key = { roomId, id: file.id }
    const saved = await app.command("library.write", { ...key, expectedVersion: file.version, text: "Before" })
    // Reproduce the original version-1 database in this test's disposable schema.
    await app.host.exec("DROP TABLE delivery_decision")
    // The first open upgrades an installed database. The second reopens the upgraded one.
    for (let boot = 0; boot < 2; boot++) {
      await restart()
      expect(await app.host.all("SELECT delivery_id FROM delivery_decision")).toEqual([])
      expect(await app.command("library.read", key)).toMatchObject({ text: "Before", version: saved.version })
    }
  })

  test("racing edits preserve a single winner after restart, without host paths or watch tables", async () => {
    const { command, core, host } = app
    expect(core.paths).toBeUndefined()
    expect(core.services.workspaces).toBeUndefined()
    for (const op of ["watch.set", "file.read", "file.write", "files.pick", "library.saveAs", "workspace.open",
      "market.install", "providers.scan", "providers.registry.install"] as const) {
      expect(core.commands.has(op)).toBe(false)
    }
    expect(await host.all(
      `SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = current_schema()
       AND tablename IN ('room_watch', 'watch_file', 'watch_card', 'watch_change')`,
    )).toEqual([])
    const { id: roomId } = await command("room.create", { name: "Edits" })
    const { id, version } = await command("library.create", { roomId, name: "main.c" })
    const editors = ["int first;", "int second;"]
    const results = await Promise.allSettled(editors.map((text) =>
      command("library.write", { id, roomId, text, expectedVersion: version }),
    ))
    const winner = results.findIndex((result) => result.status === "fulfilled")
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    expect(results[1 - winner]).toMatchObject({ status: "rejected", reason: { code: "stale" } })
    const saved = await command("library.read", { id, roomId })
    expect(saved).toMatchObject({ text: editors[winner], version: version + 1 })
    await restart()
    expect(await app.command("library.read", { id, roomId })).toEqual(saved)
    expect(await app.command("library.list", {})).toEqual({ files: [
      { id, name: "main.c", roomIds: [roomId], version: saved.version },
    ] })
    expect(await app.core.roomLog.messages(roomId)).toEqual([])
  })

  test("only explicit linked mentions put file contents in a model turn", async () => {
    const { command, core, model, faux } = app
    const spec = duckFromDefinition(DuckDefinitionSchema.parse({
      name: "Reader", model, instructions: "Review the code.", caresAbout: ["**"],
    }), "reader", "custom")
    await command("duck.save", { duckId: spec.id, expectedVersion: 0, spec })
    const [room, other] = await Promise.all(["Source", "Other"].map(name =>
      command("room.create", { name, duckIds: [spec.id] }),
    ))
    const roomId = room!.id
    const marker = crypto.randomUUID()
    let file = await command("library.create", { roomId, name: "proof.ts" })
    for (let i = 0; i < 5; i++) {
      file = await command("library.write", {
        roomId, id: file.id, expectedVersion: file.version, text: `const proof = "${marker}-${i}"`,
      })
    }
    await core.idle()
    expect(await core.watch.state(roomId)).toEqual({ files: [] })
    expect(await core.watch.changes(roomId)).toEqual([])
    expect(await core.roomLog.messages(roomId)).toEqual([])
    expect(await core.deliveries.list(roomId)).toEqual([])
    expect(faux.state.callCount).toBe(0)

    const mention = { kind: "file" as const, id: libraryPath(file) }
    const message = { text: "Review this file", refs: [mention], sendId: crypto.randomUUID(), logEpoch: 0 }
    await expect(command("message.post", { roomId: other!.id, ...message })).rejects.toMatchObject({ code: "forbidden" })
    await expect(command("message.post", {
      roomId, text: "Host path", refs: [{ kind: "file", id: "/private/example.c" }],
    })).rejects.toMatchObject({ code: "forbidden" })
    expect(await core.roomLog.messages(other!.id)).toEqual([])

    const seen: string[] = []
    faux.setResponses(["Which file?", "I see it."].map(reply => context => {
      seen.push(JSON.stringify(context))
      return fauxAssistantMessage(reply)
    }))
    await command("message.post", { roomId, text: "Please review" })
    await core.idle()
    expect(seen).toHaveLength(1)
    expect(seen[0]).not.toContain(marker)
    const receipt = await command("message.post", { roomId, ...message })
    await core.idle()
    expect(seen).toHaveLength(2)
    expect(seen[1]).toContain(`${marker}-4`)
    const messages = await core.roomLog.messages(roomId)
    expect(messages.map(m => m.author)).toEqual(["you", spec.id, "you", spec.id])
    expect(messages[2]?.refs).toEqual([{ ...mention, version: file.version }])
    expect(JSON.stringify(messages)).not.toContain(marker)
    const deliveries = await core.deliveries.list(roomId)
    expect(deliveries.map(item => [item.event.kind, item.state])).toEqual([["message", "ok"], ["message", "ok"]])
    await command("library.write", {
      roomId, id: file.id, expectedVersion: file.version, text: "changed after the mention",
    })
    await restart()
    expect(await app.command("message.post", { roomId, ...message })).toEqual(receipt)
    await app.core.idle()
    expect(await app.core.roomLog.messages(roomId)).toEqual(messages)
    expect(await app.core.deliveries.list(roomId)).toEqual(deliveries)
    expect(await app.core.deliveries.open()).toEqual([])
    expect(app.faux.state.callCount).toBe(0)
  }, 20_000)

  test("with no data folder there are no pictures, and the snapshot says so", async () => {
    const { command, core } = app
    const { id: roomId } = await command("room.create", { name: "No pictures", duckIds: [] })
    const id = "pic_00000000-0000-4000-8000-000000000001.png"
    const unavailable = { code: "unavailable" }
    await expect(command("picture.add", { roomId, data: Buffer.from("\x89PNG\r\n\x1a\n", "latin1").toString("base64") }))
      .rejects.toMatchObject(unavailable)
    await expect(command("picture.read", { roomId, id })).rejects.toMatchObject(unavailable)
    await expect(command("message.post", { roomId, text: "look", refs: [{ kind: "picture", id, name: "shot.png" }] }))
      .rejects.toMatchObject(unavailable)
    expect(await core.roomLog.messages(roomId)).toEqual([])
    await command("room.clear", { roomId })

    const frames: { payload?: { pictures?: boolean } }[] = []
    const client = core.clients.attach({ send: (text) => { frames.push(JSON.parse(text)) }, close() {} })
    client.receive(JSON.stringify({ v: 1, type: "auth", payload: { token: app.token } }))
    for (let wait = 0; frames.length === 0 && wait < 200; wait++) await Bun.sleep(10)
    expect(frames[0]?.payload?.pictures).toBe(false)
    await command("room.delete", { roomId })
  })

  test("channel removal unlinks files and honors only reviewed, unshared versions", async () => {
    const { command } = app
    const { id: roomId } = await command("room.create", { name: "Original" })
    const draft = await command("library.create", { roomId, name: "notes.txt" })
    const saved = await command("library.write", {
      roomId, id: draft.id, expectedVersion: draft.version, text: "survives",
    })
    await command("room.delete", { roomId })
    await restart()
    const call = app.command
    const { files } = await call("library.list", {})
    expect(files).toMatchObject([{ id: saved.id, roomIds: [] }])
    expect(await app.core.rooms.get(roomId)).toBeUndefined()
    const [keep, remove] = await Promise.all([
      call("room.create", { name: "Keep" }), call("room.create", { name: "Remove" }),
    ])
    const file = await call("library.link", {
      id: saved.id, expectedVersion: files[0]!.version, roomId: keep.id, attached: true,
    })
    const shared = await call("library.link", {
      id: file.id, expectedVersion: file.version, roomId: remove.id, attached: true,
    })
    const [obsolete, reviewed] = await Promise.all(["edited.txt", "remove.txt"].map(name =>
      call("library.create", { roomId: remove.id, name }),
    ))
    await call("library.write", {
      roomId: remove.id, id: obsolete!.id, expectedVersion: obsolete!.version, text: "newer edit",
    })
    await call("room.delete", {
      roomId: remove.id, deleteFiles: [shared, obsolete!, reviewed!].map(({ id, version }) => ({ id, version })),
    })
    const remaining = (await call("library.list", {})).files
    expect(remaining.map(f => f.id).sort()).toEqual([file.id, obsolete!.id].sort())
    const linked = await call("library.read", { id: file.id, roomId: keep.id })
    expect(linked).toMatchObject({ text: "survives", roomIds: [keep.id] })
    await call("library.delete", { id: file.id, expectedVersion: linked.version })
    expect((await call("library.list", {})).files).toMatchObject([{ id: obsolete!.id, roomIds: [] }])
    expect(await app.core.documents.read("library-content", reviewed!.id)).toBeUndefined()
    expect(await app.core.documents.read("library-content", file.id)).toBeUndefined()
  })
})

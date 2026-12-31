import { expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { connect, connectLink } from "@duck/client"
import {
  codingOperations, DuckDefinitionSchema, duckFromDefinition, localPolicy, DEFAULT_PARALLEL_TURNS_PER_ROOM,
  memorySecrets, operations, SurfaceClientSchema, updateOperations,
} from "@duck/contracts"
import { emptySettings, writeSettingsFile } from "@duck/contracts/settings-file"
import { createLogger, readLockOwner, resolvePaths } from "@duck/core"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { openApplication, start } from "./compose"
import { dial, localSocket } from "./pipe"

const root = resolve(import.meta.dir, "../../..")
const entry = (app: string) => join(root, "apps", app, "src/index.ts")

async function cli(url: string, ...args: string[]) {
  const child = Bun.spawn([process.execPath, entry("cli"), ...args, "--format", "json"], {
    env: { DUCC_URL: url },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [code, output, diagnostic] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  expect(diagnostic).toBe("")
  return { code, result: JSON.parse(output) }
}

async function terminalSession() {
  const dataDir = mkdtempSync(join(tmpdir(), "ducc-terminal-"))
  const app = await openApplication({
    dataDir, secrets: memorySecrets(), settings: { ...emptySettings(), localDetection: false },
    log: createLogger({ sink() {} }),
  }, "session")
  async function dispose() {
    await app.stop()
    rmSync(dataDir, { recursive: true, force: true })
  }
  try {
    const channel = readLockOwner(resolvePaths(dataDir).lock)?.channel
    if (!channel) throw new Error("Missing test channel")
    const socket = await dial(channel)
    const client = await connectLink({ url: "local", token: channel, socket: () => localSocket(socket), reconnect: false }, "tui")
    return { dataDir, core: app.core, client, async [Symbol.asyncDispose]() { await client.close(); await dispose() } }
  } catch (error) {
    await dispose()
    throw error
  }
}

test("a terminal question shows running and queued ducks only in its room until they settle", async () => {
  await using app = await terminalSession()
  const release = Promise.withResolvers<void>()
  try {
    // Hold every worker slot at the wake hook. Dropping here avoids any model calls.
    app.core.hooks.register({ hook: "duck.wake", async handler() {
      await release.promise
      return { drop: true }
    } }, "activity-test")
    const duckIds = Array.from({ length: DEFAULT_PARALLEL_TURNS_PER_ROOM + 1 }, (_, i) => `reader-${i}`)
    await Promise.all(duckIds.map(id => app.core.registry.save(duckFromDefinition(
      DuckDefinitionSchema.parse({ name: id, instructions: "Private instructions" }), id, "custom",
    ))))
    const [room, other] = await Promise.all(["Reading", "Elsewhere"].map(name => app.core.rooms.create({ name, duckIds })))
    const { client } = app
    const post = await client.invoke("message.post", { roomId: room.id, text: "What happens?", sendId: crypto.randomUUID(), logEpoch: 0 })
    if (!post.ok) throw new Error(post.error.message)
    const receipt = operations["message.post"].output.parse(post.payload)
    if (!receipt) throw new Error("Missing test receipt")
    const activity = async (roomId: string, after?: string) => {
      const reply = await client.invoke("message.list", { roomId, after })
      if (!reply.ok) throw new Error(reply.error.message)
      return operations["message.list"].output.parse(reply.payload).activity
    }
    // Poll past the question so no delivery information is available on the requested page.
    const deadline = Date.now() + 2000
    let active = await activity(room.id, receipt.messageId)
    while (active?.length !== duckIds.length && Date.now() < deadline) {
      await Bun.sleep(5)
      active = await activity(room.id, receipt.messageId)
    }
    expect(active?.map(item => item.duckId)).toEqual(duckIds)
    expect(active?.filter(item => item.state === "running")).toHaveLength(DEFAULT_PARALLEL_TURNS_PER_ROOM)
    expect(active?.filter(item => item.state === "queued")).toHaveLength(1)
    expect(await activity(other.id)).toEqual([])
    const cli = await app.core.commands.direct("cli").invoke("message.list", { roomId: room.id, after: receipt.messageId })
    expect(cli).toEqual({ ok: true, payload: { messages: [] } })
    release.resolve()
    await app.core.idle()
    expect(await activity(room.id)).toEqual([])
  } finally {
    release.resolve()
  }
}, 30_000)

test("the terminal edits a versioned duck without reading or changing hidden fields", async () => {
  await using app = await terminalSession()
  const { core, client } = app
  const duckId = "reviewer"
  const spec = duckFromDefinition(DuckDefinitionSchema.parse({
    name: "Reader", instructions: "Review", capabilities: [{ id: "private", config: { key: "sensitive" } }],
    routines: [{ id: "plugin", name: "Hidden", instruction: "hidden", on: { kind: "custom", config: "sensitive" } }],
  }), duckId, "custom")
  await core.registry.save(spec)
  const reply = await client.invoke("duck.get", { duckId })
  if (!reply.ok) throw new Error(reply.error.message)
  expect(JSON.stringify(reply)).not.toContain("sensitive")
  const duck = operations["duck.get"].output.parse(reply.payload)!
  expect(duck.spec.capabilities).toEqual([{ id: "private", config: {} }])
  expect(duck.spec.routines).toEqual([])
  const save = { duckId, spec: { ...duck.spec, name: "Reviewer" }, expectedVersion: duck.version }
  for (const change of [{ driver: "shell" }, { capabilities: [] }, { capabilities: spec.capabilities }, { routines: spec.routines }]) {
    expect(await client.invoke("duck.save", { ...save, spec: { ...save.spec, ...change } })).toMatchObject({
      ok: false, error: { code: "forbidden" },
    })
  }
  expect((await client.invoke("duck.save", save)).ok).toBe(true)
  expect(await core.registry.get(duckId)).toEqual({ ...spec, name: "Reviewer" })
  expect(await client.invoke("duck.save", save)).toMatchObject({ ok: false, error: { code: "stale" } })
  const rolled = await client.invoke("duck.rollback", { duckId, version: 1, expectedVersion: 2 })
  expect(rolled).toMatchObject({ ok: true, payload: { version: 3, spec: { name: "Reader" } } })
  expect(JSON.stringify(rolled)).not.toContain("sensitive")
  const entries = [{ id: "m", text: "Remember", source: "manual", at: 1 }]
  const edit = { duckId, entries, expectedVersion: 0 }
  expect((await client.invoke("duck.memory.set", { duckId, entries })).ok).toBe(false)
  expect((await client.invoke("duck.memory.set", edit)).ok).toBe(true)
  expect(await client.invoke("duck.memory.set", edit)).toMatchObject({ ok: false, error: { code: "stale" } })
  expect(await client.invoke("duck.memory.get", { duckId })).toEqual({ ok: true, payload: { duckId, entries, version: 1 } })
}, 30_000)

test("the terminal refuses unreviewed packages and incomplete provider operations", async () => {
  await using app = await terminalSession()
  const { client } = app
  const denied = await Promise.all([
    client.invoke("market.install", { entryId: "unreviewed" }), client.invoke("market.install", { source: "untrusted" }),
    client.invoke("market.update", { entryId: "unreviewed" }), client.invoke("market.uninstall", { entryId: "unreviewed" }),
    client.invoke("providers.restart", { providerId: "  " }), client.invoke("providers.registry.install", { source: "only" }),
    client.invoke("providers.registry.remove", { entryId: "only" }),
  ])
  for (const result of denied) expect(result).toMatchObject({ ok: false, error: { code: "refused" } })
}, 30_000)

test("the terminal exports a current message only to a registered destination in its room", async () => {
  await using app = await terminalSession()
  const { core, client, dataDir } = app
  const folder = join(dataDir, "notes")
  expect(core.paths.settingsFile.startsWith(dataDir + "/")).toBe(true)
  writeSettingsFile(core.paths.settingsFile, { ...emptySettings(), saveFolders: { markdown: folder } })
  const [room, other] = await Promise.all(["Notes", "Other"].map(name => core.rooms.create({ name, duckIds: [] })))
  const post = await client.invoke("message.post", {
    roomId: room.id, text: "Review the release notes", sendId: crypto.randomUUID(), logEpoch: 0,
  })
  if (!post.ok) throw new Error(post.error.message)
  const receipt = operations["message.post"].output.parse(post.payload)!
  const entry = { target: "markdown", kind: "message", roomId: room.id, id: receipt.messageId }
  const refused = await Promise.all([
    client.invoke("save.run", { ...entry, roomId: other.id }),
    client.invoke("save.run", { ...entry, roomId: undefined }),
    client.invoke("save.run", { ...entry, target: "toString" }),
    client.invoke("save.run", { ...entry, path: folder }),
    client.invoke("save.run", { ...entry, kind: "surface" }),
  ])
  for (const result of refused) expect(result.ok).toBe(false)
  const saved = await client.invoke("save.run", entry)
  if (!saved.ok) throw new Error(saved.error.message)
  const { path } = operations["save.run"].output.parse(saved.payload)
  expect(path.startsWith(folder + "/")).toBe(true)
  expect(await Bun.file(path).text()).toContain("Review the release notes")
  expect((await client.invoke("room.clear", { roomId: room.id })).ok).toBe(true)
  expect((await client.invoke("save.run", entry)).ok).toBe(false)
}, 30_000)

test("the terminal can manage a room but cannot remove its files, invoke arbitrary plugins or run undeclared actions", async () => {
  await using app = await terminalSession()
  const { core, client } = app
  const duckId = "member"
  await core.registry.save(duckFromDefinition(DuckDefinitionSchema.parse({ name: "Member", instructions: "" }), duckId, "custom"))
  const { id: roomId } = await core.rooms.create({ name: "Review", duckIds: [] })
  expect(await client.invoke("room.roster.add", { roomId, duckId })).toMatchObject({ ok: true, payload: { duckIds: [duckId] } })
  expect(await client.invoke("room.settings.set", { roomId, settings: { description: "Review files" } }))
    .toMatchObject({ ok: true, payload: { description: "Review files" } })
  const click = { action: "choose", params: { book: { id: 2 } } }
  const item = { type: "text", props: { text: "Choose" }, on: { click } }
  const { surface } = await core.surfaces.create({ roomId, duckId, renderer: "json-render", placement: "tab",
    source: { root: "choice", elements: { choice: item, staged: item } } })
  const read = { roomId, surfaceId: surface.id, version: surface.version }
  const action = { elementId: "choice", name: click.action, params: click.params }
  expect(await client.invoke("surface.read", read)).toMatchObject({ ok: true, payload: { actions: [action] } })
  const received: string[] = []
  core.hooks.register({ hook: "surface.action", handler(event) {
    received.push(event.name)
    return { outcome: { kind: "answer", value: "hidden" } }
  } }, "test-action")
  const command = { ...read, ...action }
  for (const invalid of [{ params: {} }, { name: "forge" }, { elementId: "staged" }, { roomId: "other" }, { version: 100 }]) {
    expect((await client.invoke("surface.action", { ...command, ...invalid })).ok).toBe(false)
  }
  expect(received).toHaveLength(0)
  expect(await client.invoke("surface.action", command)).toEqual({ ok: true, payload: { kind: "answer", value: null } })
  expect(received).toEqual(["choose"])
  core.hooks.unregister("test-action")
  // Exercise the normal owner fallback without dispatching a model turn.
  core.hooks.register({ hook: "duck.wake", handler() { return { drop: true } } }, "no-model")
  expect(await client.invoke("surface.action", command)).toEqual({ ok: true, payload: { kind: "wake", duckId, input: "" } })
  await core.idle()
  const denied = await Promise.all([
    client.invoke("room.delete", { roomId, deleteFiles: [] }), client.invoke("watch.set", { roomId, paths: ["/unlinked"] }),
    client.invoke("providers.restart", {}), client.invoke("settings.get", {}), client.invoke("message.steps", { roomId, messageId: "id" }),
    client.invoke("library.create", { roomId, name: "wrong" }), client.invoke("debug.snapshot", {}),
    client.invoke("market.inspect", { source: "untrusted" }), client.invoke("routine.run", { duckId, routineId: "id" }),
  ])
  for (const result of denied) expect(result).toMatchObject({ ok: false, error: { code: "refused" } })
  const paths = ["first", "second"].map(name => join(tmpdir(), crypto.randomUUID(), name))
  await core.watch.setList({ roomId, paths })
  expect((await client.invoke("watch.set", { roomId, paths: [] })).ok).toBe(false)
  const remaining = paths.slice(1)
  expect((await client.invoke("watch.set", { roomId, paths: remaining })).ok).toBe(true)
  expect((await client.invoke("watch.set", { roomId, paths })).ok).toBe(false)
  expect((await core.watch.get(roomId)).paths).toEqual(remaining)
  expect((await client.invoke("room.roster.remove", { roomId, duckId })).ok).toBe(true)
  expect((await client.invoke("room.clear", { roomId })).ok).toBe(true)
  expect((await client.invoke("room.delete", { roomId })).ok).toBe(true)
  expect(await core.rooms.get(roomId)).toBeUndefined()
}, 30_000)

test("a single registration reaches real CLI help and MCP discovery and dispatch", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "ducc-clients-"))
  const mcpToken = crypto.randomUUID()
  const app = await start({
    dataDir,
    mcpToken,
    secrets: memorySecrets(),
    log: createLogger({ sink() {} }),
  })
  const mcp = new Client({ name: "conformance", version: "1" })
  const direct = app.core.commands.direct("cli")
  const [socket, web] = await Promise.all([connect(app.url, "cli"), connect(app.url, "web")])
  try {
    // Assert the entire built-in exposure matrix against a real app with its bundled plugins.
    for (const surface of SurfaceClientSchema.options) {
      const expected = Object.entries({ ...operations, ...codingOperations, ...updateOperations })
        .filter(([id, op]) => localPolicy(id, op, surface))
        .map(([id]) => id)
        .sort()
      expect(
        app.core.commands
          .describe(surface)
          .map(({ id }) => id)
          .sort(),
      ).toEqual(expected)
    }
    const restricted = app.host.appUrl(mcpToken)
    await mcp.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [entry("mcp")],
        env: { DUCC_URL: restricted },
      }),
    )
    const created = await cli(app.url, "room", "create", "--json", '{"name":"Lab","duckIds":[]}')
    expect(created).toMatchObject({ code: 0, result: { ok: true, payload: { name: "Lab" } } })
    const expected = await direct.invoke("room.list", {})
    expect(expected).toMatchObject({ ok: true, payload: { rooms: [created.result.payload] } })
    const [ws, terminal, tool, listed, browser] = await Promise.all([
      socket.invoke("room.list", {}),
      cli(app.url, "room", "list"),
      mcp.callTool({ name: "ducc_room_list" }),
      mcp.listTools(),
      web.request("room.list", {}),
    ])
    expect(expected).toEqual(browser)
    expect(ws).toEqual(expected)
    expect(terminal.result).toEqual(expected)
    expect(tool.structuredContent).toEqual(expected)
    expect(listed.tools.map((tool) => tool.name)).toEqual(
      app.core.commands.describe("mcp").map(({ id }) => "ducc_" + id.replaceAll(".", "_")),
    )
    expect(listed.tools.some((tool) => tool.name === "ducc_settings_get")).toBe(false)
    // An agent on MCP writes as the command line does; an operation that names no MCP stays off it.
    expect(listed.tools.some((tool) => tool.name === "ducc_message_post")).toBe(true)
    expect(
      (await mcp.callTool({ name: "ducc_settings_set", arguments: {} })).isError,
    ).toBe(true)
    expect(await direct.invoke("room.list", {})).toEqual(expected)

    const sent = await cli(app.url, "message", "post", created.result.payload.id, "Hello from the CLI")
    expect(sent.code).toBe(0)
    const history = await direct.invoke("message.list", { roomId: created.result.payload.id })
    expect(history).toMatchObject({
      ok: true,
      payload: {
        messages: [{ parts: [{ type: "text", text: "Hello from the CLI" }] }],
      },
    })

    const notes = join(dataDir, "notes")
    writeSettingsFile(app.core.paths.settingsFile, {
      ...emptySettings(),
      saveFolders: { markdown: notes },
    })
    const [posted] = await app.core.roomLog.messages(created.result.payload.id)
    const [saved, skill, surfaces] = await Promise.all([
      cli(
        app.url,
        "save",
        "run",
        "--json",
        JSON.stringify({ target: "markdown", kind: "message", id: posted?.id }),
      ),
      socket.invoke("skill.create", { name: "notes", description: "Read notes" }),
      mcp.callTool({ name: "ducc_surface_list", arguments: { roomId: created.result.payload.id } }),
    ])
    expect(saved.code).toBe(0)
    expect(saved.result.payload.path.startsWith(notes)).toBe(true)
    expect(await Bun.file(saved.result.payload.path).text()).toContain("Hello from the CLI")
    expect(skill.ok).toBe(true)
    expect(await direct.invoke("skill.list", {})).toMatchObject({
      ok: true,
      payload: { skills: [{ name: "notes" }] },
    })
    expect(surfaces.structuredContent).toEqual({ ok: true, payload: { surfaces: [] } })

    const invalid = await direct.invoke("room.create", {})
    expect(invalid).toMatchObject({ ok: false, error: { code: "refused" } })
    expect(await socket.invoke("room.create", {})).toEqual(invalid)
    expect(await web.invoke("room.create", {})).toEqual(invalid)
    expect((await cli(app.url, "room", "create", "--json", "{")).code).toBe(2)
    expect(await cli(app.url, "room", "create")).toEqual({ code: 3, result: invalid })

    const remove = app.core.commands.define(
      "sample.echo",
      {
        ...operations["duck.versions"],
        description: "Test plugin query",
      },
      () => ({ versions: [42] }),
    )
    const help = await cli(app.url, "--help")
    expect(help.result.payload).toEqual(await direct.describe())
    expect((await mcp.listTools()).tools.map((tool) => tool.name)).toContain("ducc_sample_echo")
    const args = { duckId: "duck" }
    const echo = await direct.invoke("sample.echo", args)
    expect(echo).toEqual({ ok: true, payload: { versions: [42] } })
    expect((await cli(app.url, "sample", "echo", "--json", JSON.stringify(args))).result).toEqual(
      echo,
    )
    expect(
      (await mcp.callTool({ name: "ducc_sample_echo", arguments: args })).structuredContent,
    ).toEqual(echo)
    expect((await mcp.callTool({ name: "ducc_sample_echo" })).isError).toBe(true)
    remove()
    expect((await mcp.listTools()).tools.map((tool) => tool.name)).not.toContain("ducc_sample_echo")
    expect((await socket.invoke("sample.echo", args)).ok).toBe(false)
  } finally {
    web.close()
    socket.close()
    direct.close()
    await mcp.close()
    await app.stop()
    rmSync(dataDir, { recursive: true, force: true })
  }
}, 20000)

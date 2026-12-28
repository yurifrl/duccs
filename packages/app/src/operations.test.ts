import { expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { connect, connectLink } from "@duck/client"
import {
  codingOperations, DuckDefinitionSchema, duckFromDefinition, localPolicy, DEFAULT_PARALLEL_TURNS_PER_ROOM,
  memorySecrets, operations, SurfaceClientSchema,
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

test("a terminal question shows running and queued ducks only in its room until they settle", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "ducc-activity-"))
  const app = await openApplication({
    dataDir, secrets: memorySecrets(), settings: { ...emptySettings(), localDetection: false },
    log: createLogger({ sink() {} }),
  }, "session")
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
    const channel = readLockOwner(resolvePaths(dataDir).lock)?.channel
    if (!channel) throw new Error("Missing test channel")
    const socket = await dial(channel)
    const client = await connectLink({ url: "local", token: channel, socket: () => localSocket(socket), reconnect: false }, "tui")
    try {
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
      await client.close()
    }
  } finally {
    release.resolve()
    await app.stop()
    rmSync(dataDir, { recursive: true, force: true })
  }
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
      const expected = Object.entries({ ...operations, ...codingOperations })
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

import { expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { connect } from "@duck/client"
import { acquireLock, liveLockOwner, readLockOwner, resolvePaths } from "@duck/core"
import { awaitShutdown, readLaunch } from "../scripts/launch"
import { dial, requestStop } from "./pipe"
import { STOP_SHARED_CORE, WORKER } from "./runtime"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const root = resolve(import.meta.dir, "../../..")

/** Exercise the actual workspace commands without inheriting a URL, keys or a user's data. */
function install(overrides: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ducc-local-"))
  const { lock } = resolvePaths(dir)
  const env: Record<string, string> = {
    ...overrides,
    DUCK_DATA_DIR: dir,
    HOME: dir,
    PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
  }
  function launch(...args: string[]) {
    return Bun.spawn([process.execPath, ...args], {
      cwd: root,
      env,
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    })
  }
  const run = (script: string, ...args: string[]) => launch("run", "--shell=bun", script, ...args)
  async function cli(...args: string[]) {
    const child = run("cli", ...args, "--format", "json")
    child.stdin.end()
    const [status, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    expect(status, stderr).toBe(0)
    return JSON.parse(stdout).payload
  }
  return {
    dir,
    lock,
    env,
    launch,
    run,
    cli,
    async dispose() {
      await awaitShutdown(lock)
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

test("bare CLI, positional commands and simultaneous writers work without a server", async () => {
  const app = install()
  try {
    const help = app.run("cli")
    help.stdin.end()
    expect(await new Response(help.stdout).text()).toContain("room create")
    expect(await help.exited).toBe(0)
    const listed = await app.cli("--help")
    expect(listed).toContainEqual(
      expect.objectContaining({ id: "room.create", positionals: ["name"] }),
    )
    const attach = app.run("cli", "--connect", "room", "list")
    attach.stdin.end()
    expect(await new Response(attach.stderr).text()).toContain("No DUCCS session")
    expect(await attach.exited).toBe(1)
    expect(existsSync(join(app.dir, "duck.db"))).toBe(false)
    writeFileSync(app.lock, JSON.stringify({ pid: 4194303, startedAt: 1, dataDir: app.dir }))
    const created = await Promise.all(
      ["Cold start", "Other"].map((name) => app.cli("room", "create", name)),
    )
    const { rooms } = await app.cli("room", "list")
    expect(rooms).toHaveLength(2)
    expect(rooms).toEqual(expect.arrayContaining(created))
    expect(created[0].duckIds.length).toBeGreaterThan(0)
    expect(existsSync(join(app.dir, "last-open"))).toBe(false)
    expect(existsSync(app.lock)).toBe(false)
  } finally {
    await app.dispose()
  }
}, 30000)

test("an invalid explicit URL never redirects a write and explains how to run locally", async () => {
  const app = install({ DUCC_URL: "invalid-private-override" })
  try {
    const cli = app.run("cli", "room", "create", "Wrong folder", "--format", "json")
    cli.stdin.end()
    const [output, exit] = await Promise.all([new Response(cli.stdout).text(), cli.exited])
    expect(exit).toBe(1)
    expect(JSON.parse(output).error.message).toContain("Unset DUCC_URL")
    expect(output).not.toContain(app.env.DUCC_URL)
    expect(existsSync(join(app.dir, "duck.db"))).toBe(false)
    expect(await app.cli("--local", "room", "list")).toEqual({ rooms: [] })
  } finally {
    await app.dispose()
  }
}, 30000)

test("a real terminal pipe can post, inspect linked files and save only published defaults", async () => {
  const app = install()
  const folder = mkdtempSync(join(tmpdir(), "ducc-terminal-files-"))
  writeFileSync(join(folder, "book.txt"), "Dune")
  try {
    const child = app.launch("-e", `
      import { openClient } from "./packages/app/src/runtime.ts"
      const client = await openClient("tui")
      try {
        async function call(id, input = {}) {
          const result = await client.invoke(id, input)
          if (!result.ok) throw new Error(id + ": " + result.error.message)
          return result.payload
        }
        const operations = await client.describe()
        const { ducks } = await call("duck.list")
        const { id: roomId } = await call("room.create", { name: "Reading", duckIds: [] })
        const { id: other } = await call("room.create", { name: "Notes", duckIds: [ducks[0].id] })
        const { logEpoch } = await call("message.list", { roomId, tail: true })
        const input = { roomId, logEpoch, text: "Dune", sendId: crypto.randomUUID() }
        const posted = await call("message.post", input)
        const retry = await call("message.post", input)
        const history = await call("message.list", { roomId, tail: true })
        const path = ${JSON.stringify(folder)}
        const opened = await call("workspace.open", { roomId, path, kind: "dir" })
        const { id, root } = opened
        const file = root + "/book.txt"
        await call("workspace.change", { kind: "watch", id, roomId, path: file, enabled: true, quiet: true })
        const beforeLink = await client.invoke("file.read", { roomId: other, path: file })
        const loose = await call("workspace.open", { roomId: other, path: file, kind: "file" })
        const isolated = await call("workspace.list", { roomId })
        await call("workspace.change", { kind: "link", id: loose.id, roomId: other, attached: false })
        const linked = await call("workspace.open", { roomId: other, path, kind: "dir" })
        const grant = { duckId: ducks[0].id, access: "read", context: false, wake: false }
        await call("workspace.change", { kind: "grant", id, roomId: other, grant })
        const first = await call("workspace.list", { roomId })
        const second = await call("workspace.list", { roomId: other })
        const read = await call("file.read", { roomId, path: file })
        const denied = await client.invoke("file.write", { roomId, path: file, text: "wrong" })
        await call("workspace.change", { kind: "link", id, roomId, attached: false })
        const detached = await client.invoke("file.read", { roomId, path: file })
        const settings = await call("settings.public")
        const update = { revision: settings.revision, defaultModel: settings.defaultModel,
          capabilityDefaults: { ...settings.capabilityDefaults, canvas: { renderer: "openui" } } }
        await call("settings.update", update)
        const saved = await call("settings.public")
        const conflict = await client.invoke("settings.update", update)
        console.log(JSON.stringify({ operations, posted, retry, history, first, second, linked, grant, beforeLink, isolated,
          read, denied, detached, saved, conflict, roomId, other }))
      } finally {
        await client.close()
      }
    `)
    child.stdin.end()
    const [status, stdout, stderr] = await Promise.all([
      child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
    ])
    expect(status, stderr).toBe(0)
    const { operations, posted, retry, history, first, second, linked, grant, beforeLink, isolated,
      read, denied, detached, saved, conflict, roomId, other } = JSON.parse(stdout)
    expect(operations.map(({ id }: { id: string }) => id)).toEqual([
      "duck.get", "duck.list", "duck.memory.get", "duck.memory.set", "duck.rollback", "duck.save", "duck.versions",
      "file.read", "library.link", "library.list", "library.read", "market.inspect", "market.install", "market.list",
      "market.uninstall", "market.update", "message.list", "message.post", "page.update", "prompt.resolve",
      "providers.checkUpdate", "providers.list", "providers.registry.install", "providers.registry.remove",
      "providers.registry.search", "providers.restart", "providers.scan", "reactions.list", "replay.list", "replay.run", "room.clear",
      "room.create", "room.delete", "room.direct.open", "room.list", "room.read", "room.roster.add", "room.roster.remove", "room.settings.set",
      "routine.run", "save.run", "save.targets", "settings.public", "settings.update", "skill.create", "skill.list", "surface.action",
      "surface.comment", "surface.list", "surface.read", "surface.versions", "tab.list", "watch.get", "watch.set",
      "workspace.browse", "workspace.change", "workspace.list", "workspace.open",
    ])
    const schema = (name: string) => operations.find(({ id }: { id: string }) => id === name).inputSchema
    expect(schema("surface.read").required.sort()).toEqual(["roomId", "surfaceId", "version"])
    expect(schema("surface.versions").required.sort()).toEqual(["roomId", "surfaceId"])
    expect(schema("message.post").required.sort()).toEqual(["logEpoch", "roomId", "sendId", "text"])
    expect(schema("message.post").properties).not.toHaveProperty("ticket")
    expect(schema("room.delete").properties).not.toHaveProperty("deleteFiles")
    expect(schema("market.inspect").properties).not.toHaveProperty("source")
    for (const name of ["market.install", "market.update", "market.uninstall"]) {
      expect(schema(name).properties).not.toHaveProperty("source")
      expect(schema(name).required.sort()).toEqual(["entryId", "expectedCommit"])
    }
    expect(schema("providers.restart").required).toEqual(["providerId"])
    expect(schema("save.run").required.sort()).toEqual(["id", "kind", "roomId", "target"])
    expect(schema("save.run").properties).not.toHaveProperty("path")
    expect(schema("replay.run").properties).not.toHaveProperty("spec")
    expect(schema("duck.memory.set").required).toContain("expectedVersion")
    for (const name of ["routine.run", "replay.run", "surface.action", "surface.comment"]) {
      expect(schema(name).required).toContain("roomId")
    }
    expect(retry).toEqual(posted)
    expect(history.logEpoch).toBe(0)
    expect(history.messages).toHaveLength(1)
    expect(history.messages[0].id).toBe(posted.messageId)
    expect(isolated.folders.map(({ kind }: { kind: string }) => kind)).toEqual(["dir"])
    expect(linked.channels).toEqual([{ roomId: other, grants: [], watches: [] }])
    expect(first.folders[0].channels).toEqual([{ roomId, grants: [], watches: [
      { path: "book.txt", kind: "file", enabled: true, quiet: true },
    ] }])
    expect(second.folders[0].channels).toEqual([{ roomId: other, grants: [grant], watches: [] }])
    expect(read.text).toBe("Dune")
    for (const response of [beforeLink, denied, detached]) expect(response.ok).toBe(false)
    expect(saved.capabilityDefaults.canvas).toEqual({ renderer: "openui" })
    expect(conflict).toMatchObject({ ok: false, error: { code: "conflict" } })
    expect(existsSync(join(app.dir, "last-open"))).toBe(false)
  } finally {
    await app.dispose()
    rmSync(folder, { recursive: true, force: true })
  }
}, 30000)

test("MCP starts a headless core shared with the CLI and a later web window", async () => {
  const app = install()
  const mcp = new Client({ name: "ducc-test", version: "1" })
  let window: ReturnType<typeof app.launch> | undefined
  try {
    await mcp.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(root, "scripts/ducc.ts"), "mcp"],
        env: app.env,
      }),
    )
    const owner = readLockOwner(app.lock)
    expect(owner?.channel).toBeTruthy()
    if (process.platform !== "win32") expect(statSync(app.lock).mode & 0o077).toBe(0)
    expect(existsSync(join(app.dir, "last-open"))).toBe(false)
    const room = await app.cli(
      "room",
      "create",
      "--json",
      JSON.stringify({ name: "Shared", duckIds: [] }),
    )
    await app.cli("message", "post", room.id, "Hello from the CLI")
    const history = await app.cli("message", "list", room.id)
    expect(history.messages[0].parts[0].text).toBe("Hello from the CLI")
    // An agent on MCP writes into the same core the command line reads from.
    const made = await mcp.callTool({ name: "ducc_room_create", arguments: { name: "From MCP", duckIds: [] } })
    expect(made.isError).toBe(false)
    const rooms = await app.cli("room", "list")
    expect(rooms.rooms.map((one: { name: string }) => one.name)).toContain("From MCP")
    expect(existsSync(join(app.dir, "last-open"))).toBe(false)
    window = app.launch("packages/app/src/index.ts")
    const { url } = await readLaunch(window.stdout)
    const web = await connect(url, "web")
    try {
      expect(await web.request("room.list", {})).toEqual({ ok: true, payload: rooms })
      expect(rooms.rooms[0]).toEqual(room)
    } finally {
      web.close()
    }
    expect(readLockOwner(app.lock)?.pid).toBe(owner?.pid)
    window.kill("SIGTERM")
    await window.exited
    const visible = await mcp.callTool({ name: "ducc_room_list" })
    expect(visible.structuredContent).toEqual({ ok: true, payload: rooms })
  } finally {
    if (window && window.exitCode === null) window.kill()
    await mcp.close()
    await app.dispose()
  }
}, 30000)

test("the CLI attaches to an already running web app", async () => {
  const app = install()
  const window = app.launch("packages/app/src/index.ts")
  try {
    await readLaunch(window.stdout)
    const owner = readLockOwner(app.lock)
    const created = await app.cli("room", "create", "Window")
    expect(await app.cli("--connect", "room", "list")).toEqual({ rooms: [created] })
    expect(readLockOwner(app.lock)?.pid).toBe(owner?.pid)
  } finally {
    window.kill("SIGTERM")
    await window.exited
    await app.dispose()
  }
}, 30000)

const CORE = "packages/app/src/index.ts"

/** Repeats `attempt` until it answers. */
async function eventually<T>(attempt: () => T | Promise<T>): Promise<NonNullable<T>> {
  const deadline = Date.now() + 15000
  while (true) {
    try {
      const found = await attempt()
      if (found) return found
    } catch (error) {
      if (Date.now() > deadline) throw error
    }
    if (Date.now() > deadline) throw new Error("Timed out")
    await Bun.sleep(25)
  }
}

/** A shared core as a launcher spawns it, and a client that stays connected to it. */
async function sessionCore(app: ReturnType<typeof install>) {
  const core = app.launch(CORE, WORKER)
  const { channel, pid } = await eventually(() => liveLockOwner(app.lock))
  // The lock is taken before the pipe listens.
  const client = await eventually(() => dial(channel!))
  client.on("error", () => {})
  client.resume()
  const cut = new Promise<void>((resolve) => client.once("close", () => resolve()))
  return { core, client, cut, channel: channel!, pid }
}

async function stopRole(app: ReturnType<typeof install>) {
  const role = app.launch(CORE, STOP_SHARED_CORE)
  const [status, stderr] = await Promise.all([role.exited, new Response(role.stderr).text()])
  expect(status, stderr).toBe(0)
}

test("the stop role ends the shared core, cuts off its clients and leaves the folder free", async () => {
  const app = install()
  try {
    const first = await sessionCore(app)
    await stopRole(app)
    await first.cut
    expect(await first.core.exited).toBe(0)
    expect(existsSync(app.lock)).toBe(false)
    const second = await sessionCore(app)
    expect(second.pid).not.toBe(first.pid)
    await requestStop(await dial(second.channel), second.channel)
    await second.cut
    expect(await second.core.exited).toBe(0)
    expect(existsSync(app.lock)).toBe(false)
  } finally {
    await app.dispose()
  }
}, 30000)

test("an MCP server ends with its core, so its host sees it closed", async () => {
  const app = install()
  const mcp = new Client({ name: "ducc-test", version: "1" })
  try {
    const closed = new Promise<string>((resolve) => {
      mcp.onclose = () => resolve("closed")
    })
    await mcp.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(root, "scripts/ducc.ts"), "mcp"],
        env: app.env,
      }),
    )
    expect(readLockOwner(app.lock)?.channel).toBeTruthy()
    await stopRole(app)
    expect(await Promise.race([closed, Bun.sleep(5000).then(() => "still open")])).toBe("closed")
    expect(existsSync(app.lock)).toBe(false)
  } finally {
    await mcp.close()
    await app.dispose()
  }
}, 30000)

test("a stop with the wrong key ends nothing", async () => {
  const app = install()
  try {
    const { core, client, channel, pid } = await sessionCore(app)
    const stranger = await dial(channel)
    stranger.on("error", () => {})
    stranger.write("stop " + "0".repeat(channel.length) + "\n")
    await app.cli("--connect", "room", "list")
    expect(liveLockOwner(app.lock)?.pid).toBe(pid)
    expect(core.exitCode).toBe(null)
    stranger.destroy()
    client.destroy()
    await stopRole(app)
  } finally {
    await app.dispose()
  }
}, 30000)

test("the stop role returns when nobody owns the folder and waits for a command that does", async () => {
  const app = install()
  try {
    await stopRole(app)
    expect(existsSync(join(app.dir, "duck.db"))).toBe(false)
    const held = acquireLock(app.lock, app.dir, "command")
    const role = app.launch(CORE, STOP_SHARED_CORE)
    expect(await Promise.race([role.exited, Bun.sleep(1000).then(() => "waiting")])).toBe("waiting")
    held.release()
    expect(await role.exited).toBe(0)
  } finally {
    await app.dispose()
  }
}, 30000)

import { expect, test } from "bun:test"
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { connect } from "@duck/client"
import { WIRE_LAUNCH_PREFIX } from "@duck/contracts"
import { readLockOwner } from "@duck/core"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"

const root = resolve(import.meta.dir, "../../..")

/** Exercise the actual workspace commands without inheriting a URL, keys or a user's data. */
function install(overrides: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ducc-local-"))
  const lock = join(dir, "duck.lock")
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
      // The last connection closes the shared process after its in-flight calls have settled.
      const deadline = Date.now() + 5000
      while (existsSync(lock) && Date.now() < deadline) await Bun.sleep(25)
      expect(existsSync(lock)).toBe(false)
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

function screen(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let text = ""
  return async (match: string) => {
    while (!text.includes(match)) {
      const chunk = await reader.read()
      if (chunk.done) throw new Error("Process exited before " + match)
      text += decoder.decode(chunk.value, { stream: true })
    }
    return text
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
    expect(await new Response(attach.stderr).text()).toContain("No DUCC session")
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
    expect(
      (await mcp.callTool({ name: "ducc_room_create", arguments: { name: "Denied" } })).isError,
    ).toBe(true)
    expect(existsSync(join(app.dir, "last-open"))).toBe(false)
    window = app.launch("packages/app/src/index.ts")
    const output = await screen(window.stdout)("plugins:")
    const url = output.split(WIRE_LAUNCH_PREFIX)[1].split("\n")[0].trim()
    const web = await connect(url, "web")
    try {
      expect(await web.request("room.list", {})).toEqual({ ok: true, payload: { rooms: [room] } })
    } finally {
      web.close()
    }
    expect(readLockOwner(app.lock)?.pid).toBe(owner?.pid)
    window.kill("SIGTERM")
    await window.exited
    const visible = await mcp.callTool({ name: "ducc_room_list" })
    expect(visible.structuredContent).toEqual({ ok: true, payload: { rooms: [room] } })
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
    await screen(window.stdout)("plugins:")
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

import assert from "node:assert/strict"
import { mkdtemp, realpath, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { connect, type Link } from "@duck/client"
import {
  type CommandName, type CommandPayloads, type CommandReplies, codingActions, codingGrant,
  CODING_LIMITS, CodingTargetSchema,
  DuckDefinitionSchema, duckFromDefinition, memorySecrets, workspacesIn,
} from "@duck/contracts"
import { createLogger, resolvePaths } from "@duck/core"

import { repoRoot, start } from "../src/compose"
import { codingBrowser } from "./coding-browser"
import { fixtureDriver } from "./coding-driver"
import { launchPackaged } from "./launch"

async function installDriver(plugins: string) {
  const folder = join(plugins, fixtureDriver)
  const manifest = { id: fixtureDriver, name: "Fixture reviewer", version: "1.0.0", appVersion: "*" }
  const build = await Bun.build({
    entrypoints: [join(import.meta.dir, "coding-driver.ts")],
    target: "bun", format: "esm", naming: "index.js", outdir: folder,
  })
  if (!build.success) throw new Error("Failed to bundle the fixture driver", { cause: build.logs })
  await Bun.write(join(folder, "plugin.json"), JSON.stringify(manifest))
}

interface FixtureOptions {
  packaged?: string
  files?: Record<string, string>
}

async function prepare(root: string, files?: FixtureOptions["files"]) {
  const project = join(root, "Records")
  const other = join(root, "Independent")
  const loose = join(root, "standalone", "loose.cpp")
  const dataDir = join(root, "data")
  const configDir = join(root, "config")
  const home = join(root, "home")
  const source = join(repoRoot(), "plugins/coding/fixtures/cpp")
  const entries = Object.entries(files ?? {
    "main.cpp": Bun.file(join(source, "main.cpp")), "record.hpp": Bun.file(join(source, "record.hpp")),
  })
  assert.ok(entries.length > 0 && entries.length <= CODING_LIMITS.files)
  for (const [path] of entries) CodingTargetSchema.shape.entry.parse(path)
  const copies = [
    installDriver(resolvePaths(dataDir, configDir).plugins),
    ...entries.map(([path, content]) => Bun.write(join(project, path), content)),
    Bun.write(join(other, "record.hpp"), "struct Record { long different; };\n"),
    Bun.write(loose, Bun.file(join(source, "main.cpp"))),
    Bun.write(join(loose, "../record.hpp"), "struct Record { int privateSibling; };\n"),
  ]
  const failed = (await Promise.allSettled(copies)).find(item => item.status === "rejected")
  if (failed) throw failed.reason
  return { project, other, loose, dataDir, configDir, home }
}

export async function request<K extends CommandName>(
  client: Link, command: K, input: CommandPayloads[K],
): Promise<CommandReplies[K]> {
  const reply = await client.request(command, input)
  if (!reply.ok) throw new Error(`${command} failed: ${reply.error.message}`)
  return reply.payload
}

export async function checkWatches(client: Link, roomId: string) {
  const [library, tree] = await Promise.all([
    request(client, "workspace.list", {}), request(client, "watch.get", { roomId }),
  ])
  const linked = workspacesIn(library.folders, roomId)
  assert.deepEqual(tree.entries, [], "Expected no watched files")
  assert.ok(linked.every(folder => !folder.watches.length), "Unexpected workspace watch")
  return linked
}

const roomName = "Coding lab"
const reviewer = duckFromDefinition(DuckDefinitionSchema.parse({
  name: "Ada", title: "Code reviewer", driver: fixtureDriver,
  instructions: "Check the selected member and its declaration.",
  capabilities: [...new Set(codingActions.map(codingGrant))],
}), "ada", "custom")

export async function revokeMemory(client: Link) {
  const spec = {
    ...reviewer,
    capabilities: reviewer.capabilities.filter(grant => grant.id !== codingGrant("memory")),
  }
  await request(client, "duck.save", { duckId: spec.id, spec, expectedVersion: 1 })
}

export type CodingFixture = Awaited<ReturnType<typeof openCodingFixture>>

interface Isolation {
  observedRequests?: number
  childProcessChecks?: number
}

/** The packaged launcher has its own shared core. Sample the core's direct
 * children so a native IDE executable cannot go unnoticed behind that layer. */
function observeChildren(pid: number, isolation: Isolation) {
  let closed = false
  async function watch() {
    const pgrep = Bun.which("pgrep")
    if (!pgrep) throw new Error("Install pgrep to check the core process tree")
    while (!closed) {
      const check = Bun.spawn([pgrep, "-P", String(pid)], { stdout: "ignore", stderr: "ignore" })
      const code = await check.exited
      if (code === 0) throw new Error("The packaged core started a native child during a browser-only check")
      if (code !== 1) throw new Error("Could not observe packaged core processes")
      isolation.childProcessChecks = (isolation.childProcessChecks ?? 0) + 1
      await Bun.sleep(100)
    }
  }
  const result = watch().catch(error => error)
  return async () => {
    closed = true
    const failure = await result
    if (failure) throw failure
  }
}

export async function beforeLanguage({ browser, isolation }: CodingFixture) {
  const [result] = await browser(["eval", `({
    browser: navigator.userAgent,
    toolRequests: performance.getEntriesByType("resource")
      .filter(({ name }) => name.startsWith(new URL("coding/", document.baseURI).href))
      .map(({ name }) => new URL(name).pathname)
  })`])
  const environment = result?.result as { browser: string; toolRequests: string[] }
  assert.deepEqual(environment.toolRequests, [], "Tool assets fetched before selecting any language")
  return { ...environment, isolation }
}

export async function openCodingFixture({ packaged, files }: FixtureOptions = {}) {
  const root = await mkdtemp(join(await realpath(tmpdir()), "duccs-coding-"))
  const chrome = codingBrowser(join(root, "chrome"))
  const isolation: Isolation = {}
  let connection: Link | undefined
  let stop: (() => Promise<void>) | undefined
  async function closeWindow(window: typeof chrome) {
    const requests = await window.close()
    if (requests) isolation.observedRequests = (isolation.observedRequests ?? 0) + requests
  }
  async function shutdown() {
    try {
      await closeWindow(chrome)
    } finally {
      connection?.close()
      await stop?.()
      connection = undefined
      stop = undefined
    }
  }
  async function close() {
    try {
      await shutdown()
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
  try {
    const paths = await prepare(root, files)
    async function launch() {
      const app = packaged ? await launchPackaged(resolve(packaged), paths)
        : await start({
            dataDir: paths.dataDir, configDir: paths.configDir,
            secrets: memorySecrets(), log: createLogger({ sink() {} }),
          })
      const verify = "corePid" in app ? observeChildren(app.corePid, isolation) : undefined
      stop = async () => {
        try { await verify?.() } finally { await app.stop() }
      }
      if ("host" in app && !app.host.built) throw new Error("Run bun run build:web before --fixture")
      const pluginIds = "pluginIds" in app ? app.pluginIds : app.core.plugins.plugins().map(plugin => plugin.id)
      assert.ok(pluginIds.includes(fixtureDriver), "Fixture driver failed to load")
      const client = await connect(app.url, "web")
      connection = client
      return {
        client, pluginIds, url: app.url,
        release: "pluginIds" in app ? app.web.id : undefined,
        coreRelease: "pluginIds" in app ? app.core.id : undefined,
      }
    }
    const { url, client, release, coreRelease, pluginIds } = await launch()
    const duckId = reviewer.id
    await request(client, "duck.save", { duckId, spec: reviewer, expectedVersion: 0 })
    const { id: roomId } = await request(client, "room.create", { name: roomName, duckIds: [duckId] })

    if (import.meta.main) console.error("Fixture browser:", chrome.session)
    await chrome.open(url)
    const { session, browser } = chrome
    // One modal picker owns the screen at a time. Link the paths exactly as a user does.
    const link = (path: string, label = "Add workspace") => [
      ["find", "role", "button", "click", "--name", label, "--exact"],
      ["wait", "dialog .folder-list[aria-busy=false]"],
      ["fill", "dialog .folder-location input", path],
      ["click", "dialog .primary"],
      ["wait", "dialog[open].file-dialog", "--state", "hidden"],
    ]
    await browser(
      ["wait", "--text", roomName], ["wait", "--text", "Add workspace"],
      ...link(paths.project), ...link(paths.other), ...link(paths.loose, "Add file"),
    )
    const linked = await checkWatches(client, roomId)
    assert.equal(linked.length, 3)
    function id(path: string) {
      const entry = linked.find(folder => folder.root === path)
      assert.ok(entry, "The picker did not connect a fixture path")
      return entry.id
    }
    return {
      ...paths, root, roomId, duckId, session, browser, client, close, pluginIds,
      workspaceId: id(paths.project), otherId: id(paths.other), looseId: id(paths.loose),
      release, coreRelease, isolation,
      async withWindow<T>(run: (browser: typeof chrome.browser) => Promise<T>): Promise<T> {
        const window = codingBrowser(join(root, crypto.randomUUID()))
        try {
          await window.open(url)
          return await run(window.browser)
        } finally {
          await closeWindow(window)
        }
      },
      async restart() {
        await shutdown()
        const next = await launch()
        assert.equal(next.release, release, "Cold start selected another web release")
        assert.equal(next.coreRelease, coreRelease, "Cold start selected another core release")
        return { client: next.client, pluginIds: next.pluginIds, open: () => chrome.open(next.url) }
      },
    }
  } catch (error) {
    await close()
    throw error
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { packaged: { type: "string" } },
  })
  const fixture = await openCodingFixture(values)
  try {
    const { session, root, project, other, loose, roomId, duckId, workspaceId, otherId, looseId } = fixture
    console.log(JSON.stringify({ session, root, project, other, loose, roomId, duckId, workspaceId, otherId, looseId }))
    await new Promise<void>(done => {
      process.once("SIGINT", done)
      process.once("SIGTERM", done)
      process.stdin.once("end", done)
      process.stdin.resume()
    })
    process.stdin.pause()
  } finally {
    await fixture.close()
  }
}

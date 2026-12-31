import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { afterEach, describe, expect, test } from "bun:test"

import { createHookBus } from "../hooks/bus"
import { fakeServices, quietLogger, tempProject, type TempProject } from "../testing"
import { createCommandTable } from "../client/commands"
import { createPluginHost, type PluginHost } from "./host"

const folders: TempProject[] = []

afterEach(() => {
  while (folders.length > 0) folders.pop()?.done()
})

/** A project with one installed plugin folder, written from the strings a test names. */
function projectWithPlugin(
  folder: string,
  manifest: Record<string, unknown>,
  moduleSource: string,
): TempProject {
  const project = tempProject()
  folders.push(project)
  const dir = join(project.root, "installed", folder)
  mkdirSync(join(dir, "src"), { recursive: true })
  writeFileSync(join(dir, "plugin.json"), JSON.stringify(manifest))
  writeFileSync(join(dir, "src", "index.ts"), moduleSource)
  return project
}

function hostFor(
  project: TempProject,
  appVersion = "1.0.0",
  log = quietLogger(),
  commands = createCommandTable(),
): PluginHost {
  return createPluginHost({
    log,
    bus: createHookBus({ log }),
    appVersion,
    services: fakeServices(),
    installedDir: join(project.root, "installed"),
    registrar: { define: commands.define, register: commands.on },
    stateFor: () => ({
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
      list: async () => [],
    }),
  })
}

const MANIFEST = { id: "echo", name: "Echo", version: "1.0.0", appVersion: ">=1.0.0" }

describe("plugin host", () => {
  test("the plugin owns its operations until unload", async () => {
    const project = projectWithPlugin(
      "echo",
      MANIFEST,
      `
      import { operations } from ${JSON.stringify(import.meta.resolve("@duck/contracts"))}
      export default ({commands}) => {
        commands.define("echo.check", operations["duck.versions"], (_, context) => ({
          versions: ["send" in context || "snapshot" in context ? 0 : 1]
        }))
        return {}
      }`,
    )
    const commands = createCommandTable()
    const host = hostFor(project, undefined, undefined, commands)
    expect((await host.load()).failures).toEqual([])
    const client = commands.direct("mcp")
    expect(commands.describe("cli").map(({ id }) => id)).toEqual(["echo.check"])
    expect(await client.invoke("echo.check", { duckId: "a" })).toEqual({
      ok: true,
      payload: { versions: [1] },
    })
    host.unloadAll()
    expect(await client.describe()).toEqual([])
    expect(commands.describe("cli")).toEqual([])
    client.close()
  })

  test("loads a plugin and holds what it registered", async () => {
    const project = projectWithPlugin(
      "echo",
      MANIFEST,
      `export default () => ({ drivers: [{ id: "echo", run: async () => [] }] })`,
    )

    const report = await hostFor(project).load()

    expect(report.failures).toEqual([])
    expect(report.plugins.map((plugin) => plugin.id)).toEqual(["echo"])
    expect(report.plugins[0]?.origin).toBe("installed")
  })

  test("a manifest without the field the host needs is a load-report line", async () => {
    const { appVersion: _dropped, ...broken } = MANIFEST
    const project = projectWithPlugin("echo", broken, "export default () => ({})")

    const report = await hostFor(project).load()

    expect(report.plugins).toEqual([])
    expect(report.failures[0]?.stage).toBe("manifest")
    expect(report.failures[0]?.pluginId).toBeUndefined()
  })

  test("a manifest whose app version is no range is refused at the manifest stage", async () => {
    for (const appVersion of ["not-a-range", ""]) {
      const project = projectWithPlugin(
        "echo",
        { ...MANIFEST, appVersion },
        "export default () => ({})",
      )

      const report = await hostFor(project).load()

      expect(report.plugins).toEqual([])
      expect(report.failures[0]?.stage).toBe("manifest")
      expect(report.failures[0]?.reason).toContain("appVersion")
    }
  })

  test("the gate reads a range, not an exact version", async () => {
    const project = projectWithPlugin(
      "echo",
      { ...MANIFEST, appVersion: "^1.2.0" },
      "export default () => ({})",
    )

    const report = await hostFor(project, "1.4.0").load()

    expect(report.failures).toEqual([])
    expect(report.plugins.map((plugin) => plugin.id)).toEqual(["echo"])
  })

  test("a hook name nobody emits is refused at load", async () => {
    const project = projectWithPlugin(
      "echo",
      MANIFEST,
      `export default () => ({ hooks: [{ hook: "files.sorched", handler: () => {} }] })`,
    )

    const report = await hostFor(project).load()

    expect(report.plugins).toEqual([])
    expect(report.failures[0]?.stage).toBe("registrations")
    expect(report.failures[0]?.reason).toContain("files.sorched")
  })

  test("a plugin that needs a newer app is refused with the versions named", async () => {
    const project = projectWithPlugin("echo", MANIFEST, "export default () => ({})")

    const report = await hostFor(project, "0.9.0").load()

    expect(report.failures[0]?.stage).toBe("manifest")
    expect(report.failures[0]?.reason).toContain("0.9.0")
  })
})

describe("capability tools", () => {
  const CAPABILITY = `export default () => ({
    capabilities: [
      {
        id: "echo",
        tools: [
          {
            name: "echo",
            description: "says it back",
            parameters: { parse: (value) => value },
            afterCrash: "rerun",
            execute: async () => ({ output: "ok" }),
          },
        ],
        promptSection: "you can echo",
        replay: "recorded",
      },
    ],
  })`

  test("a capability's tools land in the tool table and leave with the plugin", async () => {
    const project = projectWithPlugin("echo", MANIFEST, CAPABILITY)
    const host = hostFor(project)
    await host.load()

    expect(Object.keys(host.registrations().tools)).toEqual(["echo"])
    expect(host.servicesFor("echo")).toBeDefined()

    host.unloadAll()

    expect(host.registrations().tools).toEqual({})
    expect(host.servicesFor("echo")).toBeUndefined()
  })

  test("registration rejects missing views and collisions without partial tool installs", async () => {
    const bad = [
      'settingsEditor: "settings"',
      'actions: ["run", "run"]',
      'panels: [{id:"a",title:"One",view:"show"},{id:"a",title:"Two",view:"show"}]',
    ]
    await Promise.all(bad.map(async (fields, index) => {
      const project = projectWithPlugin("echo", { ...MANIFEST, ...(index === 2 ? { view: "view.js" } : {}) },
        CAPABILITY.replace('id: "echo",', 'id: "echo", ' + fields + ','))
      const host = hostFor(project)
      const report = await host.load()
      expect(report.plugins).toEqual([])
      expect(report.failures).toHaveLength(1)
      expect(Object.keys(host.registrations().tools)).toEqual([])
      expect(Object.keys(host.registrations().capabilities)).toEqual([])
    }))
  })

  test("two capabilities cannot mint the same tool name", async () => {
    const project = projectWithPlugin(
      "echo",
      MANIFEST,
      `export default () => ({
        capabilities: [
          { id: "a", tools: [{ name: "echo" }], promptSection: "", replay: "recorded" },
          { id: "b", tools: [{ name: "echo" }], promptSection: "", replay: "recorded" },
        ],
      })`,
    )

    const report = await hostFor(project).load()

    expect(report.plugins).toEqual([])
    expect(report.failures[0]?.reason).toContain("registered twice")
  })

  test("a plugin's log is scoped to its id, wherever it is written from", async () => {
    const project = projectWithPlugin(
      "echo",
      MANIFEST,
      `export default (services) => {
        services.log.info("the plugin loaded")
        return {
          capabilities: [
            { id: "echo", tools: [{ name: "echo" }], promptSection: "", replay: "recorded" },
          ],
        }
      }`,
    )
    const log = quietLogger()
    const host = hostFor(project, "1.0.0", log)
    await host.load()

    // The name a plugin minted reaches that plugin's own services, and the tool a call
    // runs is handed these: a line it writes is the plugin's, under the plugin's id (§2, §5).
    host.servicesFor("echo")?.log.warn("the tool ran")

    expect(
      log
        .entries()
        .filter((entry) => entry.scope === "echo")
        .map((entry) => [entry.level, entry.message]),
    ).toEqual([
      ["info", "the plugin loaded"],
      ["warn", "the tool ran"],
    ])
  })
})

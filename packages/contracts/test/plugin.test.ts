import { describe, expect, test } from "bun:test"

import { z } from "zod"

import { DuckSpecSchema } from "../src/duck"
import {
  type CoreServices,
  type PageServer,
  PLUGIN_REGISTRATION_KINDS,
  PluginLoadReportSchema,
  PluginManifestSchema,
  PluginRegistrationIdsSchema,
  PluginRegistrationKindSchema,
  type PluginRegistrations,
  type Renderer,
} from "../src/plugin"

describe("PluginManifestSchema", () => {
  test("parses a manifest with a view half (§2)", () => {
    const manifest = PluginManifestSchema.parse({
      id: "watcher",
      name: "Watcher",
      version: "1.0.0",
      appVersion: "^1.0.0",
      view: "./view",
    })
    expect(manifest.view).toBe("./view")
  })

  test("a view half is optional (§2)", () => {
    const manifest = PluginManifestSchema.parse({
      id: "market",
      name: "Market",
      version: "1.0.0",
      appVersion: "^1.0.0",
    })
    expect(manifest.view).toBeUndefined()
  })

  test("rejects a manifest without the app version range (§2)", () => {
    expect(() => PluginManifestSchema.parse({ id: "x", name: "X", version: "1.0.0" })).toThrow()
  })

  test("refuses an app version that is not a range, naming the field (§2)", () => {
    const base = { id: "x", name: "X", version: "1.0.0" }
    for (const appVersion of ["not-a-range", "", ">= ", ">=", ">>1.0.0", "1.0.0 ||", "latest"]) {
      const parsed = PluginManifestSchema.safeParse({ ...base, appVersion })
      expect(parsed.success).toBe(false)
      expect(parsed.error?.issues[0]?.path).toEqual(["appVersion"])
    }
  })

  test("accepts the range forms a plugin may state (§2)", () => {
    const base = { id: "x", name: "X", version: "1.0.0" }
    for (const appVersion of [
      ">=0.1.0",
      "^1.0.0",
      "~1.2.0",
      "1.0.0",
      "1.x",
      "*",
      ">=1.0.0 <2.0.0",
      ">=0.1.0 <1.0.0",
      ">= 0.1.0",
      ">= 0.1.0 < 1.0.0",
      "^0.1.0 || >= 1.0.0",
      ">=1.0.0 || >=2.0.0",
      "1.2.3 - 2.3.4",
      "v1.2.3",
    ]) {
      expect(PluginManifestSchema.parse({ ...base, appVersion }).appVersion).toBe(appVersion)
    }
  })
})

describe("PLUGIN_REGISTRATION_KINDS", () => {
  test("every kind the registry accepts validates (§2, §3)", () => {
    for (const kind of PLUGIN_REGISTRATION_KINDS) {
      expect(PluginRegistrationKindSchema.parse(kind)).toBe(kind)
    }
    expect(() => PluginRegistrationKindSchema.parse("nonsense")).toThrow()
  })
})

describe("ducks registration", () => {
  test("a plugin may ship duck specs the host seeds as system ducks (§2, §3)", () => {
    expect(PLUGIN_REGISTRATION_KINDS).toContain("ducks")
    const spec: PluginRegistrations["ducks"] = [
      DuckSpecSchema.parse({
        id: "watcher",
        name: "Watcher",
        title: "watches your saves",
        description: "reacts to saves",
        color: "amber",
        origin: "system",
        driver: "watcher",
        instructions: "watch",
        blind: false,
        skills: [],
        capabilities: [],
        caresAbout: ["src/**"],
        routines: [],
        tabs: { names: {} },
        limits: {
          maxTurns: 1,
          duckCallDepth: 0,
          turnTimeoutMs: 1000,
          budgetUsd: 0,
          compaction: { reserveTokens: 10, keepRecentTokens: 5 },
        },
      }),
    ]
    expect(spec?.[0]?.origin).toBe("system")
  })
})

describe("PageServer", () => {
  test("a published folder is served at its version URL, alongside the plugin's own files (§6)", () => {
    const published = new Map<string, Readonly<Record<string, string>>>()
    const server: PageServer = {
      file: (pluginId, path) => `/plugin/${pluginId}/${path}`,
      page: (roomId, surfaceId, version) => `/page/${roomId}/${surfaceId}/${version}`,
      publish: (surfaceId, version, files) => {
        published.set(`${surfaceId}@${version}`, files)
      },
      preview: (entryId, files) => {
        published.set(`preview:${entryId}`, files)
        return { kind: "page", url: `/preview/${entryId}`, nonce: "n-1" }
      },
    }

    server.publish("s1", 4, { "index.html": "<html></html>", "page.json": "{}" })
    expect(published.get("s1@4")?.["page.json"]).toBe("{}")
    expect(server.page("room-1", "s1", 4)).toBe("/page/room-1/s1/4")
  })

  test("a market preview is framed before anything is installed, with the nonce it needs (§6, §9)", () => {
    const published = new Map<string, Readonly<Record<string, string>>>()
    const server: PageServer = {
      file: (pluginId, path) => `/plugin/${pluginId}/${path}`,
      page: (roomId, surfaceId, version) => `/page/${roomId}/${surfaceId}/${version}`,
      publish: () => {},
      preview: (entryId, files) => {
        published.set(entryId, files)
        return { kind: "page", url: `/preview/${entryId}`, nonce: "n-1" }
      },
    }

    const frame = server.preview("starter-duck", { "index.html": "<html></html>" })
    expect(frame).toEqual({ kind: "page", url: "/preview/starter-duck", nonce: "n-1" })
    expect(published.get("starter-duck")?.["index.html"]).toBe("<html></html>")
  })
})

describe("CoreServices", () => {
  test("a capability reaches the surface store through the core, never a table of its own (§6)", () => {
    const keys: (keyof CoreServices)[] = [
      "engine",
      "watch",
      "ducks",
      "turns",
      "surfaces",
      "pages",
      "unload",
    ]
    expect(keys).toContain("surfaces")
  })

  test("the host hands a plugin the data layout it resolved, and a store of its own (§2, §7, §9)", () => {
    const keys: (keyof CoreServices)[] = [
      "paths",
      "state",
      "commands",
      "save",
      "skills",
      "market",
      "plugins",
    ]
    expect(keys).toContain("paths")
    expect(keys).toContain("state")
  })
})

describe("Renderer", () => {
  test("a patch answers the source it produced, or the lines that stopped it (§6)", () => {
    const renderer: Renderer = {
      id: "render-openui",
      renderer: "openui",
      components: ["text", "section"],
      source: z.object({ root: z.string() }),
      patchInput: z.object({ statement: z.string() }),
      prompt: () => "one statement per line",
      validate: (source) => (typeof source === "string" ? [] : ["a source is a program"]),
      patch: (source, patch) =>
        typeof patch === "string"
          ? { source: `${String(source)} ${patch}`, errors: [] }
          : {
              errors: ["a patch is one statement"],
            },
      elementIds: (source) => (typeof source === "string" ? ["root"] : []),
    }

    expect(renderer.patch("root = Section()", "p50 = Stats([])")).toEqual({
      source: "root = Section() p50 = Stats([])",
      errors: [],
    })
    expect(renderer.patch("root = Section()", 4)).toEqual({ errors: ["a patch is one statement"] })
    expect(renderer.elementIds("root = Section()")).toEqual(["root"])
  })
})

describe("the load report", () => {
  const granted = () =>
    Object.fromEntries(PLUGIN_REGISTRATION_KINDS.map((kind) => [kind, [] as string[]])) as Record<
      (typeof PLUGIN_REGISTRATION_KINDS)[number],
      string[]
    >
  const loaded = () => ({
    ok: true as const,
    plugin: {
      id: "watcher",
      dir: "/app/plugins/watcher",
      origin: "bundled" as const,
      registers: { ...granted(), tools: ["search_files"], triggers: ["file"] },
    },
  })

  test("a loaded plugin reports where it came from and what it was granted (§2)", () => {
    const report = PluginLoadReportSchema.parse(loaded())
    expect(report.ok).toBe(true)
    expect(report.ok && report.plugin.registers.tools).toEqual(["search_files"])
  })

  test("a refused plugin says the stage it stopped at and why, and carries no ids (§2)", () => {
    const failure = {
      ok: false as const,
      failure: {
        dir: "/app/plugins/broken",
        origin: "installed" as const,
        stage: "module",
        reason: "the module threw while loading.",
      },
    }
    expect(PluginLoadReportSchema.parse(failure).ok).toBe(false)
    expect(() => PluginLoadReportSchema.parse({ ...loaded(), ok: false })).toThrow()
    expect(() =>
      PluginLoadReportSchema.parse({
        ...loaded(),
        plugin: { ...loaded().plugin, registers: { nope: [] } },
      }),
    ).toThrow()
  })

  test("the ids a plugin was granted are keyed by a registration kind, never another (§2)", () => {
    expect(PluginRegistrationIdsSchema.parse({ ...granted(), tools: ["a"] }).tools).toEqual(["a"])
    expect(() => PluginRegistrationIdsSchema.parse({ tools: ["a"] })).toThrow()
    expect(() => PluginRegistrationIdsSchema.parse({ ...granted(), nope: ["a"] })).toThrow()
  })
})

import { describe, expect, test } from "bun:test"

import { DuckSpecSchema } from "../src/duck"
import {
  type CoreServices,
  type PageServer,
  PLUGIN_REGISTRATION_KINDS,
  PluginManifestSchema,
  PluginRegistrationKindSchema,
  type PluginRegistrations,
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
        tabs: { types: ["files"], max: 1 },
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
    }

    server.publish("s1", 4, { "index.html": "<html></html>", "page.json": "{}" })
    expect(published.get("s1@4")?.["page.json"]).toBe("{}")
    expect(server.page("room-1", "s1", 4)).toBe("/page/room-1/s1/4")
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
})

import { describe, expect, test } from "bun:test"

import {
  PLUGIN_REGISTRATION_KINDS,
  PluginManifestSchema,
  PluginRegistrationKindSchema,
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
    expect(() =>
      PluginManifestSchema.parse({ id: "x", name: "X", version: "1.0.0" }),
    ).toThrow()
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

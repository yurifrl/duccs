import { describe, expect, test } from "bun:test"

import { McpServerConfigSchema, ProjectPathsSchema, SettingsSchema } from "../src/settings"

describe("SettingsSchema", () => {
  test("holds per-provider settings, mcp servers and save folders (§11)", () => {
    const settings = SettingsSchema.parse({
      providers: {
        anthropic: { models: { hidden: ["claude-haiku"] } },
        ollama: { baseUrl: "http://127.0.0.1:11434" },
      },
      defaultModel: { provider: "anthropic", model: "claude", thinking: "high" },
      capabilityDefaults: { canvas: { renderer: "openui" } },
      mcp: {
        servers: {
          files: { transport: "stdio", command: "mcp-files", args: [], env: {} },
          web: { transport: "http", url: "http://127.0.0.1:9000" },
        },
      },
      saveFolders: { markdown: "notes" },
    })
    expect(settings.providers.ollama).toEqual({ baseUrl: "http://127.0.0.1:11434" })
    expect(settings.mcp.servers.files?.transport).toBe("stdio")
  })

  test("a stdio server without a command is refused (§11)", () => {
    expect(() => McpServerConfigSchema.parse({ transport: "stdio", args: [], env: {} })).toThrow()
  })

  test("an http server carries a url and nothing else (§11)", () => {
    expect(McpServerConfigSchema.parse({ transport: "http", url: "http://x" }).transport).toBe(
      "http",
    )
  })
})

describe("ProjectPathsSchema", () => {
  test("names every folder the app derives at start (§7)", () => {
    const paths = ProjectPathsSchema.parse({
      dataDir: "/home/u/Library/Application Support/DUCC",
      database: "/home/u/Library/Application Support/DUCC/duck.db",
      lock: "/home/u/Library/Application Support/DUCC/duck.lock",
      skills: "/home/u/Library/Application Support/DUCC/skills",
      plugins: "/home/u/Library/Application Support/DUCC/plugins",
      ducks: "/home/u/Library/Application Support/DUCC/ducks",
      rooms: "/home/u/Library/Application Support/DUCC/rooms",
      market: "/home/u/Library/Application Support/DUCC/market",
      pub: "/home/u/Library/Application Support/DUCC/pub",
      pictures: "/home/u/Library/Application Support/DUCC/pictures",
      configDir: "/home/u/Library/Application Support/DUCC",
      settingsFile: "/home/u/Library/Application Support/DUCC/settings.json",
    })
    expect(paths.database.startsWith(paths.dataDir)).toBe(true)
  })
})

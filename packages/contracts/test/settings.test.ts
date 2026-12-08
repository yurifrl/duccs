import { describe, expect, test } from "bun:test"

import { McpServerConfigSchema, ProjectPathsSchema, SettingsSchema } from "../src/settings"

describe("SettingsSchema", () => {
  test("holds provider configs, mcp servers and save folders (§11)", () => {
    const settings = SettingsSchema.parse({
      providers: [
        { id: "anthropic", keyEnv: "ANTHROPIC_API_KEY", hasKey: true },
        { id: "ollama", baseUrl: "http://127.0.0.1:11434", hasKey: false },
      ],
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
    expect(settings.providers[0]?.hasKey).toBe(true)
    expect(settings.providers[1]?.baseUrl).toBe("http://127.0.0.1:11434")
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
      dataDir: "/home/u/Library/Application Support/Duck Legion",
      database: "/home/u/Library/Application Support/Duck Legion/duck.db",
      lock: "/home/u/Library/Application Support/Duck Legion/duck.lock",
      skills: "/home/u/Library/Application Support/Duck Legion/skills",
      plugins: "/home/u/Library/Application Support/Duck Legion/plugins",
      ducks: "/home/u/Library/Application Support/Duck Legion/ducks",
      rooms: "/home/u/Library/Application Support/Duck Legion/rooms",
      market: "/home/u/Library/Application Support/Duck Legion/market",
      pub: "/home/u/Library/Application Support/Duck Legion/pub",
      configDir: "/home/u/Library/Application Support/Duck Legion",
      settingsFile: "/home/u/Library/Application Support/Duck Legion/settings.json",
    })
    expect(paths.database.startsWith(paths.dataDir)).toBe(true)
  })
})

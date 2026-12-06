import { describe, expect, test } from "bun:test"

import { McpServerConfigSchema, ProjectPathsSchema, SettingsSchema } from "../src/settings"

describe("SettingsSchema", () => {
  test("holds keys per provider, mcp servers and save folders (§11)", () => {
    const settings = SettingsSchema.parse({
      modelKeys: { anthropic: "sk-test" },
      defaultModel: { provider: "anthropic", model: "claude", thinking: "high" },
      mcp: {
        servers: {
          files: { transport: "stdio", command: "mcp-files", args: [], env: {} },
          web: { transport: "http", url: "http://127.0.0.1:9000" },
        },
      },
      saveFolders: { markdown: "notes" },
    })
    expect(settings.modelKeys.anthropic).toBe("sk-test")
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
      root: "/work",
      dataDir: "/work/.rubber-duck",
      database: "/work/.rubber-duck/duck.db",
      lock: "/work/.rubber-duck/duck.lock",
      skills: "/work/.rubber-duck/skills",
      plugins: "/work/.rubber-duck/plugins",
      ducks: "/work/.rubber-duck/ducks",
      rooms: "/work/.rubber-duck/rooms",
      market: "/work/.rubber-duck/market",
      settingsFile: "/work/.rubber-duck/settings.json",
    })
    expect(paths.database.startsWith(paths.dataDir)).toBe(true)
  })
})

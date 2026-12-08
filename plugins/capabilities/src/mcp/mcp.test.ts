import { afterAll, describe, expect, test } from "bun:test"
import type { McpServerConfig, Tool } from "@duck/contracts"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { callContext, fakeCore } from "../test-support"
import { createMcpServer, stopMcp } from "./client"
import { createMcpCapability, mcpCapability } from "./index"

/**
 * The fixture server, spawned the way the app spawns one: the bun binary running a file, over a
 * real stdin/stdout pipe (§11). Nothing here is stubbed, so a wrong transport, a missed handshake
 * or a call sent before discovery fails this suite.
 */
const fixture: McpServerConfig = {
  transport: "stdio",
  command: process.execPath,
  args: [fileURLToPath(new URL("./fixture-server.ts", import.meta.url))],
  env: {},
}

const core = fakeCore()
const toolNamed = (tools: readonly Tool[], name: string): Tool => {
  const found = tools.find((tool) => tool.name === name)
  if (found === undefined) throw new Error(`the capability has no ${name} tool`)
  return found
}

const bound = createMcpCapability(fixture)
const callBound = toolNamed(bound.tools, "mcp_call")
const listBound = toolNamed(bound.tools, "mcp_list")
/** The config-shaped capability, as a duck's grant reaches it: the server comes from `ctx.config`. */
const callConfigured = toolNamed(mcpCapability.tools, "mcp_call")
const configured = callContext(core, { config: { server: fixture } })

afterAll(async () => {
  await stopMcp()
})

describe("the mcp capability", () => {
  test("calls a tool on the server the grant names, and returns its words", async () => {
    const answered = await callConfigured.execute({ tool: "echo", args: { text: "hi" } }, configured)

    expect(answered.output).toContain("hi")
    expect(answered.part).toBeUndefined()
  })

  test("answers an unknown tool with the names the server does list", async () => {
    const missing = await callBound.execute({ tool: "nope", args: {} }, callContext(core))

    expect(missing.output).toContain('no tool named "nope"')
    expect(missing.output).toContain("echo")
  })

  test("lists the server's tools, with each one's description", async () => {
    const listed = await listBound.execute({}, callContext(core))

    expect(listed.output).toContain("- echo: Answer with the text it was given.")
  })

  test("tells a duck with no server wired what its grant is missing", async () => {
    const bare = toolNamed(mcpCapability.tools, "mcp_call")
    const refused = await bare.execute({ tool: "echo", args: {} }, callContext(core))

    expect(refused.output).toContain("no MCP server")
    expect(refused.part).toBeUndefined()
  })

  test("refuses a call with no tool name before it reaches the server", async () => {
    expect(toolNamed(mcpCapability.tools, "mcp_call").parameters.safeParse({}).success).toBe(false)
    expect(
      toolNamed(mcpCapability.tools, "mcp_call").parameters.safeParse({ tool: "echo" }).success,
    ).toBe(true)
  })
})

describe("the sessions this module opens", () => {
  test("starts a server on first use, reuses it, and ends it on request", async () => {
    const dir = mkdtempSync(join(tmpdir(), "duck-mcp-"))
    const marks = join(dir, "spawns")
    const pidFile = join(dir, "pid")
    const serverFile = fileURLToPath(new URL("./fixture-server.ts", import.meta.url))
    // The child records its pid and leaves a mark as it starts, so the test can count
    // its children and ask whether each one is still running.
    const config: McpServerConfig = {
      transport: "stdio",
      command: "/bin/sh",
      args: [
        "-c",
        `echo $$ > '${pidFile}'; printf . >> '${marks}'; exec '${process.execPath}' '${serverFile}'`,
      ],
      env: {},
    }
    const spawned = (): number => {
      try {
        return readFileSync(marks, "utf8").length
      } catch {
        return 0
      }
    }
    const running = (): boolean => {
      try {
        process.kill(Number(readFileSync(pidFile, "utf8").trim()), 0)
        return true
      } catch {
        return false
      }
    }

    const link = createMcpServer(config)
    try {
      // Nothing runs until a tool needs the server.
      expect(spawned()).toBe(0)

      await link.tools()
      expect(spawned()).toBe(1)
      expect(running()).toBe(true)

      // A second call reuses the session the first started.
      await link.tools()
      expect(spawned()).toBe(1)

      // A stop ends that server, and the next use starts one of its own.
      await stopMcp()
      expect(running()).toBe(false)
      await link.tools()
      expect(spawned()).toBe(2)
      expect(running()).toBe(true)
    } finally {
      // Trailing sessions are this test's to end, or their children outlive the run.
      await stopMcp()
      await link.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

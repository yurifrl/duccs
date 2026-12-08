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

describe("the sessions this module opened (F22)", () => {
  const serverFile = fileURLToPath(new URL("./fixture-server.ts", import.meta.url))

  /** A server that leaves a mark every time it is spawned, so a test can count its children. */
  function marking(marks: string): McpServerConfig {
    return {
      transport: "stdio",
      command: "/bin/sh",
      args: ["-c", `printf . >> '${marks}'; exec '${process.execPath}' '${serverFile}'`],
      env: {},
    }
  }

  test("a stopped session is forgotten, and a reconnected one is never tracked again (F22)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "duck-mcp-"))
    const marks = join(dir, "spawns")
    const spawned = (): number => {
      try {
        return readFileSync(marks, "utf8").length
      } catch {
        return 0
      }
    }

    const link = createMcpServer(marking(marks))
    try {
      // The set holds this link by object identity, once, at creation.
      expect(spawned()).toBe(0)

      await link.tools()
      expect(spawned()).toBe(1)

      // A second call reuses the session the first started.
      await link.tools()
      expect(spawned()).toBe(1)

      // Stop ends that session and empties the set.
      await stopMcp()

      // The handle still works: it starts a fresh child the module will never see.
      await link.tools()
      expect(spawned()).toBe(2)

      // And the second stop closes nothing, because the reconnected session
      // left the set behind when it was first emptied.
      await stopMcp()
      await link.tools()
      expect(spawned()).toBe(2)
    } finally {
      // The leaked session is still this test's to end, or its child outlives the run.
      await link.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

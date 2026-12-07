import { afterAll, describe, expect, test } from "bun:test"
import type { McpServerConfig, Tool } from "@duck/contracts"
import { fileURLToPath } from "node:url"

import { callContext, fakeCore } from "../test-support"
import { stopMcp } from "./client"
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

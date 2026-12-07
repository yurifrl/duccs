import { describe, expect, test } from "bun:test"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js"

import { fixtureServer } from "./fixture-server"

/**
 * The fixture the `mcp` capability's test points its config at (§5). Its own test keeps the
 * fixture honest: a server that registered a different tool, or answered with something else,
 * would make the capability test pass for the wrong reason.
 */
describe("the fixture MCP server", () => {
  test("serves one echo tool over a real transport", async () => {
    const server = fixtureServer()
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: "duck-fixture-test", version: "0.0.0" })
    await Promise.all([server.connect(serverSide), client.connect(clientSide)])

    try {
      const listed = await client.listTools()
      expect(listed.tools.map((tool) => tool.name)).toEqual(["echo"])

      const answered = CallToolResultSchema.parse(
        await client.callTool({ name: "echo", arguments: { text: "hi" } }),
      )
      const first = answered.content[0]
      expect(first?.type).toBe("text")
      expect(first?.type === "text" ? first.text : "").toBe("hi")
      expect(answered.isError).not.toBe(true)
    } finally {
      await client.close()
      await server.close()
    }
  })
})

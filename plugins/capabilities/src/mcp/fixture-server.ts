import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"

/**
 * A real MCP server on a real stdio pipe, so the `mcp` capability's test exercises the SDK's
 * handshake, discovery and call over the wire instead of a stand-in that could pass while the
 * transport is wrong (§5). One tool, `echo`, answers the text it is given.
 */
export function fixtureServer(): McpServer {
  const server = new McpServer({ name: "duck-fixture", version: "0.0.0" })
  server.registerTool(
    "echo",
    {
      description: "Answer with the text it was given.",
      inputSchema: { text: z.string() },
    },
    ({ text }) => ({ content: [{ type: "text", text }] }),
  )
  return server
}

/**
 * Serves until the client closes the pipe, when the test points the capability at this file with
 * the bun binary. Guarded so importing the module for its type does not start a server.
 */
if (import.meta.main) {
  await fixtureServer().connect(new StdioServerTransport())
}

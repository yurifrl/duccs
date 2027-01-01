import { openClient } from "@duck/app/runtime"
import type { OperationClient, OperationInfo } from "@duck/contracts"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"

// Operation IDs contain only alphanumeric segments, so this mapping is injective.
function tool({ id, description, inputSchema, effect }: OperationInfo) {
  return {
    name: "ducc_" + id.replaceAll(".", "_"),
    description,
    inputSchema: { ...inputSchema, type: "object" as const },
    annotations: { readOnlyHint: effect === "read" },
  }
}

export function createServer(client: OperationClient) {
  const server = new Server({ name: "ducc", version: "0.1.0" }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (await client.describe()).map(tool),
  }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const operation = (await client.describe()).find((entry) => tool(entry).name === params.name)
    const result = operation
      ? await client.invoke(operation.id, params.arguments ?? {}, signal)
      : { ok: false as const, error: { code: "unsupported", message: "Unknown tool" } }
    return {
      isError: !result.ok,
      structuredContent: result,
      content: [{ type: "text", text: JSON.stringify(result) }],
    }
  })
  server.onclose = () => client.close()
  return server
}

export async function main() {
  let server: ReturnType<typeof createServer> | undefined
  // The core can end under this server: the desktop app stops it when it updates. The server
  // ends with it, so its host sees a server it can start again and not one whose every call fails.
  const client = await openClient("mcp", { onDisconnect: () => void server?.close() })
  server = createServer(client)
  try {
    process.stdin.once("end", () => void server.close())
    await server.connect(new StdioServerTransport())
  } catch (error) {
    await client.close()
    throw error
  }
}

if (import.meta.main)
  await main().catch((error) => {
    console.error(error instanceof Error ? error.message : "DUCCS could not start")
    process.exitCode = 1
  })

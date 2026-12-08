import { randomUUID } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { toolFields, type HarnessTurn, type MessagePart } from "@duck/contracts"

/** The one server the duck's tools are offered under (§3), the same name the Claude driver uses. */
export const TOOL_SERVER_NAME = "duck"

/** One turn's tools, served over loopback until the turn ends (§3). */
export interface ToolServer {
  /**
   * Where the agent reaches them: loopback on a port nobody else chose, under a name only this
   * turn was told, so another process on the machine cannot call a duck's tools (§3).
   */
  url: string
  /** Stops serving: the transports go, then the socket (§3). */
  close(): Promise<void>
}

/**
 * Serves one turn's tools over streamable HTTP on 127.0.0.1 (§3).
 *
 * The agent calls a tool, the call goes back into the core through the turn that opened it, so the
 * block, the canvas version or the duck call lands in the room exactly as it does for a duck on the
 * bundled engine. A tool whose arguments are not one object cannot be offered and is left out, as
 * the Claude driver leaves it out.
 */
export async function serveTools(
  turn: HarnessTurn,
  collect: (part: MessagePart) => void,
): Promise<ToolServer> {
  const secret = randomUUID()
  const path = `/${secret}/mcp`
  const sessions = new Map<string, StreamableHTTPServerTransport>()

  function build(): McpServer {
    const server = new McpServer({ name: TOOL_SERVER_NAME, version: "0.0.0" })
    for (const offered of turn.tools) {
      const shape = toolFields(offered)
      if (shape === undefined) continue
      server.registerTool(
        offered.name,
        { description: offered.description, inputSchema: shape },
        async (args: Record<string, unknown>) => {
          const answer = await turn.call({ callId: `call_${randomUUID()}`, name: offered.name, args })
          if (answer.part !== undefined) collect(answer.part)
          return {
            content: [{ type: "text" as const, text: answer.output }],
            ...(answer.failed === true ? { isError: true } : {}),
          }
        },
      )
    }
    return server
  }

  const http = createServer((request, response) => {
    void answer(request, response)
  })

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.url !== path && request.url !== `${path}/`) {
      response.writeHead(404).end()
      return
    }
    try {
      const body: unknown = await read(request)
      const known = sessions.get(String(request.headers["mcp-session-id"] ?? ""))
      if (known !== undefined) {
        await known.handleRequest(request, response, body)
        return
      }
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => {
          sessions.set(id, transport)
        },
      })
      const server = build()
      await server.connect(transport)
      await transport.handleRequest(request, response, body)
    } catch {
      // A body this server cannot read is a 400, not a request left hanging until the turn ends.
      if (!response.headersSent) response.writeHead(400).end()
      else response.end()
    }
  }

  await new Promise<void>((resolve) => {
    http.listen(0, "127.0.0.1", resolve)
  })
  const address = http.address()
  const port = typeof address === "object" && address !== null ? address.port : 0

  return {
    url: `http://127.0.0.1:${port}${path}`,
    async close() {
      for (const transport of sessions.values()) await transport.close().catch(() => undefined)
      sessions.clear()
      http.closeAllConnections()
      await new Promise<void>((resolve) => {
        http.close(() => resolve())
      })
    },
  }
}

/** The request's body, as the transport expects it: the JSON it was sent, or nothing for a GET (§3). */
async function read(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  const raw = Buffer.concat(chunks).toString("utf8")
  return raw === "" ? undefined : (JSON.parse(raw) as unknown)
}

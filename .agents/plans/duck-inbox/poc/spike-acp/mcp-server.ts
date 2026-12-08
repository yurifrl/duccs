// Tiny MCP server used by the ACP spike. One tool: duck_ping.
//
//   bun run mcp-server.ts            # stdio transport
//   bun run mcp-server.ts --http 8123  # streamable HTTP on 127.0.0.1:8123
//
// Every call appends a line to acp-spike/mcp-calls.log so the driver can prove
// the tool actually ran, independent of what the model says.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import * as path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const CALLS_LOG = path.join(ROOT, "mcp-calls.log");
const TRANSPORT = process.argv[2] === "--http" ? "http" : "stdio";
const PORT = Number(process.argv[3] ?? 0);

function buildServer(): McpServer {
  const server = new McpServer({ name: "acp-spike-duck", version: "1.0.0" });
  server.registerTool(
    "duck_ping",
    {
      title: "Duck ping",
      description: "Echoes the given word back prefixed with pinged:",
      inputSchema: { word: z.string().describe("word to echo") },
    },
    async ({ word }) => {
      appendFileSync(CALLS_LOG, `${new Date().toISOString()}\t${TRANSPORT}\t${word}\n`);
      return { content: [{ type: "text", text: `pinged:${word}` }] };
    },
  );
  return server;
}

if (TRANSPORT === "stdio") {
  const server = buildServer();
  await server.connect(new StdioServerTransport());
  process.stderr.write(`[mcp-server] stdio ready\n`);
} else {
  // Stateful streamable HTTP: one server+transport per MCP session id.
  const sessions = new Map<string, StreamableHTTPServerTransport>();
  const httpServer = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      void (async () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        const body: unknown = raw ? JSON.parse(raw) : undefined;
        const existing = sessions.get(String(req.headers["mcp-session-id"] ?? ""));
        if (existing) {
          await existing.handleRequest(req, res, body);
          return;
        }
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => {
            sessions.set(id, transport);
          },
        });
        const server = buildServer();
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
      })();
    });
  });
  httpServer.listen(PORT, "127.0.0.1", () => {
    process.stderr.write(`[mcp-server] http listening on 127.0.0.1:${PORT}\n`);
  });
}

import type { McpServerConfig } from "@duck/contracts"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js"
import { CallToolResultSchema, type ContentBlock } from "@modelcontextprotocol/sdk/types.js"

/** One tool a server lists, as much of it as the model needs to pick one (§5). */
export interface McpTool {
  name: string
  description: string
}

/** What a call came to: the server's answer, or the names it offered instead (§5). */
export type McpCallOutcome =
  | { kind: "answer"; text: string; isError: boolean }
  | { kind: "unknown-tool"; names: string[] }

/** One server as a tool sees it: a session that starts on first use and lasts until it dies (§5). */
export interface McpServer {
  /** Every tool the server lists right now; a server may add one between calls (§5). */
  tools(): Promise<McpTool[]>
  /** Calls one tool, after checking the name against the list so a miss can name the ones that exist (§5). */
  call(tool: string, args: Record<string, unknown>): Promise<McpCallOutcome>
  /** Ends the session; a later call starts a fresh one. Idempotent. */
  close(): Promise<void>
}

/**
 * The transport a config names (§11): a stdio command the app spawns, or a streamable HTTP URL.
 * The stdio child inherits the platform's default environment merged with the config's own, so a
 * server that needs `PATH` still reads it while a server that needs a token gets only that one.
 */
function transportFor(config: McpServerConfig): Transport {
  if (config.transport === "stdio") {
    return new StdioClientTransport({
      command: config.command,
      args: config.args,
      env: config.env,
    })
  }
  return new StreamableHTTPClientTransport(new URL(config.url))
}

/**
 * One MCP session, started the first time a tool needs it (§5). A capability's tool list is
 * static while a server's is not, so discovery happens here at call time, on a session the next
 * call reuses — and a session the server ended is forgotten rather than called against forever.
 */
class ServerLink implements McpServer {
  readonly #config: McpServerConfig
  /** Bumped whenever the link starts over, so a late `onclose` cannot forget a newer session. */
  #attempt = 0
  #live: Promise<Client> | undefined

  constructor(config: McpServerConfig) {
    this.#config = config
  }

  async tools(): Promise<McpTool[]> {
    const listed = await (await this.#connect()).listTools()
    return listed.tools.map((tool) => ({ name: tool.name, description: tool.description ?? "" }))
  }

  async call(tool: string, args: Record<string, unknown>): Promise<McpCallOutcome> {
    const client = await this.#connect()
    const listed = await client.listTools()
    const names = listed.tools.map((entry) => entry.name)
    if (!names.includes(tool)) return { kind: "unknown-tool", names }

    // The answer crosses a process boundary, so the SDK's own result schema checks it before
    // anything reads it; the SDK's TypeScript surface leaves it `unknown` here (§5).
    const result = CallToolResultSchema.parse(await client.callTool({ name: tool, arguments: args }))
    const text = result.content.map(textOf).join("\n\n")
    return { kind: "answer", text, isError: result.isError === true }
  }

  async close(): Promise<void> {
    const live = this.#live
    this.#live = undefined
    this.#attempt += 1
    opened.delete(this)
    if (live === undefined) return
    try {
      await (await live).close()
    } catch {
      // A session that never opened has nothing to close; its own failure is the caller's to report.
    }
  }

  #connect(): Promise<Client> {
    if (this.#live !== undefined) return this.#live
    const attempt = ++this.#attempt
    // The set is the sessions teardown has to end, so a link joins it when a session starts
    // rather than when the link is made (§5).
    opened.add(this)
    const live = this.#open(attempt).catch((error: unknown) => {
      // A failed attempt is not remembered, or every later call would replay its error (§5).
      if (this.#attempt === attempt) {
        this.#live = undefined
        opened.delete(this)
      }
      throw error
    })
    this.#live = live
    return live
  }

  async #open(attempt: number): Promise<Client> {
    // A session the server ended leaves a client that can never answer again; dropping it below
    // means the next call starts a fresh server instead of failing every time (§5).
    const client = new Client({ name: "ducc", version: "0.0.0" })
    client.onclose = () => {
      if (this.#attempt === attempt) {
        this.#live = undefined
        opened.delete(this)
      }
    }
    await client.connect(transportFor(this.#config))
    return client
  }
}

/**
 * Every session this module has open, so teardown can end them all (§2, §5). A link is here
 * only while a session is running: it joins as one starts and leaves when one ends, so a stop
 * ends the app's servers and nothing else.
 */
const opened = new Set<McpServer>()

/** The server a config names, as one capability instance's tools see it (§5). */
export function createMcpServer(config: McpServerConfig): McpServer {
  return new ServerLink(config)
}

/**
 * Ends every session this module started. A capability has no teardown hook of its own, so the
 * host's `services.unload` should call this once plugin teardown is wired (§2, §5); until then a
 * spawned server ends with the app's process tree.
 */
export async function stopMcp(): Promise<void> {
  const links = [...opened]
  opened.clear()
  await Promise.all(links.map((server) => server.close()))
}

/** One content block as a line the model can read (§5). */
function textOf(block: ContentBlock): string {
  switch (block.type) {
    case "text":
      return block.text
    case "image":
    case "audio":
      return `[${block.type} ${block.mimeType}]`
    case "resource":
      return "text" in block.resource ? block.resource.text : `[resource ${block.resource.uri}]`
    case "resource_link":
      return `[resource ${block.name}]`
  }
  // A block kind a newer server sends is still worth a line rather than a silent gap in the answer.
  return "[a content block this client cannot read]"
}

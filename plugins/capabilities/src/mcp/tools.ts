import { type McpServerConfig, McpServerConfigSchema, type Tool, type ToolContext } from "@duck/contracts"
import { z } from "zod"

import { bounded } from "../output"
import { createMcpServer, type McpCallOutcome, type McpServer, type McpTool } from "./client"

/** The capability's config: the one server a duck's grant is wired to (§3, §11). */
export const McpCapabilityConfigSchema = z.object({ server: McpServerConfigSchema })
export type McpCapabilityConfig = z.infer<typeof McpCapabilityConfigSchema>

export const mcpCallParameters = z.object({
  /** A tool the server lists; a name it does not list is answered with the ones that exist. */
  tool: z.string().min(1),
  /** The tool's own arguments, as `mcp_list` and the server's description of it call them. */
  args: z.record(z.string(), z.unknown()).optional(),
})

export const mcpListParameters = z.object({})

/**
 * The tools of one `mcp` capability instance (§3, §5). `bound` is the server the capability was
 * built with; without one, each call reads the server the duck's grant names. Sessions live in the
 * instance's own table, so two ducks wired to one server share a session and two servers never do.
 */
export function createMcpTools(bound?: McpServerConfig): Tool[] {
  const links = new Map<string, McpServer>()

  const linkFor = (config: McpServerConfig): McpServer => {
    // One session per distinct server: a stdio one is identified by what it spawns, an HTTP one by
    // the URL it talks to, so a table shared by two ducks never crosses the two (§5). The env is
    // sorted because two grants written in a different key order name the same server.
    const key =
      config.transport === "stdio"
        ? JSON.stringify({
            transport: config.transport,
            command: config.command,
            args: config.args,
            env: Object.entries(config.env).sort(([left], [right]) => left.localeCompare(right)),
          })
        : JSON.stringify({ transport: config.transport, url: config.url })
    const known = links.get(key)
    if (known !== undefined) return known
    const started = createMcpServer(config)
    links.set(key, started)
    return started
  }

  /** The link this call is for, or the line a duck with no server wired reads instead (§5). */
  const serverFor = (ctx: ToolContext): { link: McpServer } | { error: string } => {
    if (bound !== undefined) return { link: linkFor(bound) }
    const parsed = McpCapabilityConfigSchema.safeParse(ctx.config)
    if (!parsed.success) {
      return {
        error:
          "This duck has no MCP server in its mcp config, so there is no server to call. Its grant needs { server: { transport, … } }.",
      }
    }
    return { link: linkFor(parsed.data.server) }
  }

  /** A session that failed is ended rather than kept, so the next call starts the server over (§5). */
  const failed = async (link: McpServer, error: unknown): Promise<string> => {
    await link.close()
    const reason = error instanceof Error ? error.message : String(error)
    return `The MCP server could not be reached: ${reason}`
  }

  const listTools: Tool = {
    name: "mcp_list",
    description: "List the tools the MCP server this duck is wired to offers, one per line.",
    parameters: mcpListParameters,
    afterCrash: "rerun",
    async execute(_args, ctx) {
      const server = serverFor(ctx)
      if ("error" in server) return { output: server.error }

      let listed: McpTool[]
      try {
        listed = await server.link.tools()
      } catch (error) {
        return { output: await failed(server.link, error) }
      }

      if (listed.length === 0) return { output: "The MCP server lists no tools." }
      const lines = listed.map((tool) =>
        tool.description === ""
          ? `- ${tool.name}`
          : `- ${tool.name}: ${tool.description.replace(/\s+/g, " ").trim()}`,
      )
      return { output: bounded(lines.join("\n")) }
    },
  }

  const callTool: Tool = {
    name: "mcp_call",
    description:
      "Call one tool on the MCP server this duck is wired to. `mcp_list` says which tools it offers.",
    parameters: mcpCallParameters,
    // A call the process died inside may already have reached the server, and running it again
    // would repeat its effect on someone else's system, so it is reported interrupted (§5).
    afterCrash: "interrupt",
    async execute(args, ctx) {
      const { tool, args: given } = mcpCallParameters.parse(args)
      const server = serverFor(ctx)
      if ("error" in server) return { output: server.error }

      let outcome: McpCallOutcome
      try {
        outcome = await server.link.call(tool, given ?? {})
      } catch (error) {
        return { output: await failed(server.link, error) }
      }

      if (outcome.kind === "unknown-tool") {
        const offered =
          outcome.names.length === 0
            ? "It lists no tools at all."
            : `It lists: ${outcome.names.join(", ")}.`
        return { output: bounded(`The MCP server has no tool named "${tool}". ${offered}`) }
      }

      const text = outcome.text === "" ? "The server answered with nothing." : outcome.text
      return { output: bounded(outcome.isError ? `The server's tool failed: ${text}` : text) }
    },
  }

  return [listTools, callTool]
}

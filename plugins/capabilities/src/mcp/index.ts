import type { Capability, McpServerConfig, Tool } from "@duck/contracts"

import { createMcpTools, McpCapabilityConfigSchema } from "./tools"

/** The `mcp` capability's prompt section (§3, §5). */
export const MCP_PROMPT = [
  "The `mcp` capability reaches one MCP server: `mcp_list` says which tools it offers and",
  "`mcp_call` runs one of them with that tool's own arguments. Ask for the list before calling — a",
  "name the server does not offer is answered with the names it does — and pass a tool's arguments",
  "as its own schema describes them, not as prose. An answer is the server's own words, so carry",
  "the value it gave you rather than a guess at what it meant.",
].join("\n")

/**
 * One `mcp` capability over a given tool set, so the bound form and the config-shaped one cannot
 * drift apart (§3).
 */
function mcpOver(tools: Tool[]): Capability {
  return {
    id: "mcp",
    description: "Call the tools an MCP server offers.",
    configSchema: McpCapabilityConfigSchema,
    tools,
    promptSection: MCP_PROMPT,
    // A replay would fire the server's tools a second time on someone else's system, so a room
    // replaying a turn refuses them instead (§5, §8).
    replay: "refused",
  }
}

/**
 * An `mcp` capability bound to one server, so a duck whose grant carries no config still reaches
 * the server the app wired it to (§3, §11).
 */
export function createMcpCapability(server: McpServerConfig): Capability {
  return mcpOver(createMcpTools(server))
}

/** The capability the app ships: the server comes from the duck's grant. */
export const mcpCapability: Capability = mcpOver(createMcpTools())

/** The config schema, exported here so a caller naming the capability gets both in one import. */
export { McpCapabilityConfigSchema }
export type { McpCapabilityConfig } from "./tools"

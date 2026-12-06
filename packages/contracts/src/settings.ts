import { z } from "zod"

import { ModelRefSchema } from "./duck"

/** A configured MCP server: a stdio command, or an HTTP URL (§11). */
export const McpServerConfigSchema = z.discriminatedUnion("transport", [
  z.object({
    transport: z.literal("stdio"),
    command: z.string().min(1),
    args: z.array(z.string()),
    env: z.record(z.string(), z.string()),
  }),
  z.object({
    transport: z.literal("http"),
    url: z.string().min(1),
  }),
])
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>

/** The settings document: model keys, default model, MCP servers and save folders (§11). */
export const SettingsSchema = z.object({
  /** Provider to key. The environment wins at read time; a key is written only when absent. */
  modelKeys: z.record(z.string(), z.string()),
  defaultModel: ModelRefSchema.optional(),
  mcp: z.object({ servers: z.record(z.string(), McpServerConfigSchema) }),
  /** Save target id to the folder it writes into. */
  saveFolders: z.record(z.string(), z.string()),
})
export type Settings = z.infer<typeof SettingsSchema>

/** The `.rubber-duck/` layout as plain data (§7). */
export const ProjectPathsSchema = z.object({
  /** The project folder that holds `.rubber-duck/`. */
  root: z.string().min(1),
  /** `.rubber-duck/`, which holds everything the app stores. */
  dataDir: z.string().min(1),
  database: z.string().min(1),
  lock: z.string().min(1),
  skills: z.string().min(1),
  plugins: z.string().min(1),
  ducks: z.string().min(1),
  rooms: z.string().min(1),
  market: z.string().min(1),
  settingsFile: z.string().min(1),
})
export type ProjectPaths = z.infer<typeof ProjectPathsSchema>

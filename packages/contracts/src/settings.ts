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

/**
 * One model provider as the settings sheet shows it (§11). Whether a key exists
 * is a fact a read answers; the key itself never travels out — the environment
 * wins at read time, and a new key is written through `settings.set`'s own field.
 */
export const ProviderSettingsSchema = z.object({
  id: z.string().min(1),
  /** An OpenAI-compatible endpoint; the provider's own when absent. */
  baseUrl: z.string().min(1).optional(),
  /** The environment variable the key is read from. */
  keyEnv: z.string().min(1).optional(),
  /** Whether a key is present. The key is never part of a settings read (§11). */
  hasKey: z.boolean(),
})
export type ProviderSettings = z.infer<typeof ProviderSettingsSchema>

/** The settings document: providers, the default model, capability defaults, MCP servers and save folders (§11). */
export const SettingsSchema = z.object({
  providers: z.array(ProviderSettingsSchema),
  defaultModel: ModelRefSchema.optional(),
  /** Capability id to the config a new grant of it starts from (§3, §11). */
  capabilityDefaults: z.record(z.string(), z.unknown()),
  mcp: z.object({ servers: z.record(z.string(), McpServerConfigSchema) }),
  /** Save target id to the folder it writes into (§10, §11). */
  saveFolders: z.record(z.string(), z.string()),
  /**
   * Extra folders of definition files (§9), beside the one the config folder always has. Each is
   * a marketplace: every definition file in it is listed there. `~/` is the home folder.
   */
  definitionFolders: z.array(z.string().min(1)).default([]),
})
export type Settings = z.infer<typeof SettingsSchema>

/** A key written beside the document, for one provider (§11). */
export const SettingsKeyWriteSchema = z.object({
  provider: z.string().min(1),
  value: z.string().min(1),
})
export type SettingsKeyWrite = z.infer<typeof SettingsKeyWriteSchema>

/**
 * What `settings.set` carries (§11): the document as the sheet now shows it,
 * written whole, and a key when the person typed one. The key is stored outside
 * the document, so a settings read never echoes it back.
 */
export const SettingsWriteSchema = z.object({
  settings: SettingsSchema,
  key: SettingsKeyWriteSchema.optional(),
})
export type SettingsWrite = z.infer<typeof SettingsWriteSchema>

/** What `models.list` answers (§11): each configured provider and the models it offers. */
export const ModelCatalogSchema = z.object({
  providers: z.array(z.object({ id: z.string().min(1), models: z.array(z.string().min(1)) })),
})
export type ModelCatalog = z.infer<typeof ModelCatalogSchema>

/** The data folder's layout as plain data (§7): one place per user, wherever it is. */
export const ProjectPathsSchema = z.object({
  /** The data folder, which holds everything the app stores. */
  dataDir: z.string().min(1),
  database: z.string().min(1),
  lock: z.string().min(1),
  skills: z.string().min(1),
  plugins: z.string().min(1),
  ducks: z.string().min(1),
  rooms: z.string().min(1),
  market: z.string().min(1),
  /** `<dataDir>/pub/`, where a published page version lands (§6). */
  pub: z.string().min(1),
  /**
   * The folder a person may edit by hand (§11): the settings file and the definition folders.
   * Nothing the app needs lives only here; everything in it can also be done in the interface.
   */
  configDir: z.string().min(1),
  /** The settings document, in the config folder; the layout names it so no plugin rebuilds it. */
  settingsFile: z.string().min(1),
})
export type ProjectPaths = z.infer<typeof ProjectPathsSchema>

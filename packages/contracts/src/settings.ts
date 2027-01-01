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
 * A custom agent (§3): an ACP agent the person pointed the app at by hand. It is stored as a
 * settings entry, because that is what it is, and its `id` is the provider id it appears under. The
 * dialog that writes one emits exactly this value; no folder of its own is involved.
 */
export const CustomAgentSchema = z.object({
  /** What its provider is called everywhere; "Lowercase letters, numbers, or hyphens." */
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  /** The program its source starts, already an agent that speaks the protocol. */
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  /** The variables its process starts with: name to value. */
  env: z.record(z.string(), z.string()).default({}),
  /** A command the person runs to see how it spends a plan, when it has one. */
  usageCommand: z.string().optional(),
})
export type CustomAgent = z.infer<typeof CustomAgentSchema>

/**
 * The settings document: per-provider settings, the default model, capability defaults, MCP
 * servers, custom agents and save folders (§11).
 */
export const SettingsSchema = z.object({
  /**
   * One entry per provider id, holding a `ProviderEntry` beside whatever that provider's own schema
   * says, and nothing the core knows. A key is never part of a settings read; it is written through
   * `settings.set` (§11).
   */
  providers: z.record(z.string(), z.unknown()).default({}),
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
  /** The ACP agents the person added by hand (§3); a provider source turns each into a provider. */
  customAgents: z.array(CustomAgentSchema).default([]),
  /** Whether a source looks around this computer for local model servers and ACP agents (§3). */
  localDetection: z.boolean().default(true),
})
export type Settings = z.infer<typeof SettingsSchema>

/**
 * What the app stores in a provider's settings entry (§3, §11): the models a picker leaves out, the
 * variables a turn on it reads, whether it is offered at all, and the values the provider's own
 * `configSchema` describes. The app owns this shape; a provider's own fields sit in `config` beside
 * it, so neither has to know the other's keys.
 */
export const ProviderEntrySchema = z.object({
  /** Model ids every picker leaves out. */
  hiddenModels: z.array(z.string().min(1)).default([]),
  /** Variables added to every turn that runs on this provider: name to value. */
  env: z.record(z.string(), z.string()).default({}),
  /** Off keeps the provider, and every model it lists, out of every picker. */
  enabled: z.boolean().default(true),
  /** The provider's own values, as its `configSchema` describes them. */
  config: z.record(z.string(), z.unknown()).default({}),
})
export type ProviderEntry = z.infer<typeof ProviderEntrySchema>

/**
 * One provider's entry, with the app's defaults filled in where the document said nothing (§3). An
 * entry written in a shape this build does not know reads as a fresh one: the app never migrates.
 */
export function providerEntry(settings: Settings, providerId: string): ProviderEntry {
  const stored = ProviderEntrySchema.safeParse(settings.providers[providerId] ?? {})
  return stored.success ? stored.data : ProviderEntrySchema.parse({})
}

export const MAX_PROVIDER_KEY_LENGTH = 16384
export const ProviderKeyValueSchema = z.string().trim().min(1).max(MAX_PROVIDER_KEY_LENGTH).regex(/^[^\s\x00-\x1f\x7f]+$/)

/** A null value removes the key for this provider. */
export const SettingsKeyWriteSchema = z.strictObject({
  provider: z.string().min(1),
  value: ProviderKeyValueSchema.nullable(),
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
  /** `<dataDir>/pictures/`, where the pictures of each room's messages are kept. */
  pictures: z.string().min(1),
  /**
   * The folder a person may edit by hand (§11): the settings file and the definition folders.
   * Nothing the app needs lives only here; everything in it can also be done in the interface.
   */
  configDir: z.string().min(1),
  /** The settings document, in the config folder; the layout names it so no plugin rebuilds it. */
  settingsFile: z.string().min(1),
})
export type ProjectPaths = z.infer<typeof ProjectPathsSchema>

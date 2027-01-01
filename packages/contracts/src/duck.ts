import { z } from "zod"

import type { MessagePart } from "./message"
import type { TurnPicture } from "./picture"
import type { HarnessTurn } from "./services"
import type { HOME_MOUNT, Tool, WORK_MOUNT } from "./tools"
import type { StorageMode } from "./wire"

/** A duck's id. Ducks are addressed by id everywhere: roster, messages, wakes. */
export type DuckId = string

/** Values that form part of a local mount must stay within that mount. */
function folderName(value: string): boolean {
  return !!value && value === value.trim() && value !== "." && value !== ".." && value.isWellFormed()
    && !/[/\\:\x00-\x1f\x7f]/u.test(value)
}

/** A live ID must also be distinct from a conversation or a historical document. */
export const DuckInstallIdSchema = z.string()
  .min(1, "A duck needs an ID. Set id in the definition or use a named file.")
  .refine((id) => folderName(id) && !/[@#]/.test(id), "Use a duck ID without paths, # or the version separator @.")

/** A provider, a model id and how hard it thinks; falls back to the app default (§3). */
export const ModelRefSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  thinking: z.enum(["low", "medium", "high"]).optional(),
})
export type ModelRef = z.infer<typeof ModelRefSchema>

/** A named block of prompt text with its place in the order (§2, §3). */
export const PromptSectionSchema = z.object({
  id: z.string().min(1),
  order: z.number().int(),
  text: z.string(),
})
export type PromptSection = z.infer<typeof PromptSectionSchema>

/** A reason a duck wakes. The core routes the event and never interprets it (§3). */
export const TriggerSchema = z.union([
  z.object({ kind: z.literal("file"), pattern: z.string() }),
  z.object({ kind: z.literal("schedule"), every: z.string() }),
  z.object({ kind: z.literal("comment"), surface: z.string().optional() }),
  z.object({ kind: z.literal("message"), pattern: z.string().optional() }),
  z.object({ kind: z.string().min(1), config: z.unknown() }),
])
export type Trigger = z.infer<typeof TriggerSchema>

/** Only a local workspace emits file changes. Autosaves never wake a duck. */
export function isTriggerAvailable(kind: Trigger["kind"], storageMode: StorageMode = "local"): boolean {
  return kind !== "file" || storageMode === "local"
}

/** A named instruction with a trigger (§3). */
export const RoutineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  instruction: z.string(),
  on: TriggerSchema,
})
export type Routine = z.infer<typeof RoutineSchema>

/** Plugin triggers can carry private configuration. Omit their entire routine from public copies. */
export const publicRoutine = ({ on }: Routine) => !("config" in on)

/**
 * What the duck calls the tabs it opens, by tab type (§3, §6). A duck owns no tab until one of its
 * calls has something to show there; the tab then carries the name set here. A type left out takes
 * the title the duck gave what it wrote.
 */
export const DuckTabsSchema = z.object({
  names: z.record(z.string().min(1), z.string()).default({}),
})
export type DuckTabs = z.infer<typeof DuckTabsSchema>

/** The name a duck's config gives its tab of one type; undefined when it sets none (§3, §6). */
export function tabNameOf(spec: { tabs: DuckTabs }, type: string): string | undefined {
  const name = spec.tabs.names[type]?.trim()
  return name === undefined || name === "" ? undefined : name
}

/** Loop bounds, not permissions (§3). */
export const DuckLimitsSchema = z.object({
  maxTurns: z.number().int().positive(),
  duckCallDepth: z.number().int().nonnegative(),
  turnTimeoutMs: z.number().int().positive(),
  budgetUsd: z.number().nonnegative(),
  compaction: z.object({
    reserveTokens: z.number().int().nonnegative(),
    keepRecentTokens: z.number().int().nonnegative(),
  }),
})
export type DuckLimits = z.infer<typeof DuckLimitsSchema>

/** A granted capability, with its own config (§3). */
export const GrantedCapabilitySchema = z.object({
  id: z.string().min(1),
  config: z.unknown(),
})
export type GrantedCapability = z.infer<typeof GrantedCapabilitySchema>

/** Only changes in membership require a grant confirmation. Editing a field keeps the same grant. */
export function grantChanges(before: readonly GrantedCapability[], after: readonly GrantedCapability[]): string[] {
  const previous = new Set(before.map(grant => grant.id))
  const next = new Set(after.map(grant => grant.id))
  return [...new Set([...previous, ...next])].filter(id => previous.has(id) !== next.has(id))
}

/** A duck, as one versioned document: data, not code (§3). */
export const DuckSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  title: z.string(),
  description: z.string(),
  color: z.string(),
  origin: z.enum(["installed", "custom"]),
  /** Set exclusively by the host when it reconciles the ducks shipped with the app. */
  bundled: z.literal(true).optional(),
  /**
   * Whether the duck joins a new channel by itself (§3). Left out means enabled: a duck you have is
   * on until you switch it off in the library. A disabled duck stays in the library and in the
   * channels it is already in.
   */
  enabled: z.boolean().optional(),
  /**
   * Whether the duck wakes when another duck speaks in the channel (§3, §4). Left out means no: a
   * duck answers the person, and hears the other ducks only once it is told to.
   */
  wakesOnDucks: z.boolean().optional(),
  /**
   * Whether what this duck posts may wake the ducks that listen for others (§3, §4). Left out means
   * no.
   */
  wakesDucks: z.boolean().optional(),
  /**
   * The driver that runs this duck, for a duck that is code rather than a model. A duck without one
   * runs on the driver its model's provider names (§3).
   */
  driver: z.string().min(1).optional(),
  instructions: z.string(),
  replyStyle: z.string().optional(),
  model: ModelRefSchema.optional(),
  blind: z.boolean(),
  skills: z.array(z.string()),
  capabilities: z.array(GrantedCapabilitySchema),
  /** The default routine's file patterns. */
  caresAbout: z.array(z.string()),
  routines: z.array(RoutineSchema),
  tabs: DuckTabsSchema.default({ names: {} }),
  limits: DuckLimitsSchema,
})
export type DuckSpec = z.infer<typeof DuckSpecSchema>

/** Validate writable definitions without losing read access to older documents. */
export const DuckInstallSpecSchema = DuckSpecSchema.extend({
  id: DuckInstallIdSchema,
  skills: z.array(z.string().refine(folderName, "A skill name must be one folder name.")),
})

/** The loop bounds a duck gets when nothing says otherwise (§3). */
export const DEFAULT_DUCK_LIMITS: DuckLimits = {
  maxTurns: 12,
  duckCallDepth: 1,
  turnTimeoutMs: 120_000,
  budgetUsd: 1.5,
  compaction: { reserveTokens: 8_000, keepRecentTokens: 24_000 },
}

/**
 * A duck as a person writes it in a definition file (§3, §9): the spec, with everything that has
 * a sensible default left out. Only a name and its instructions are required, so a file is a few
 * lines; whatever is written is the spec's own field under the spec's own name, and nothing else
 * is accepted. A capability may be written as its id alone.
 */
export const DuckDefinitionSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().min(1),
    title: z.string().default(""),
    description: z.string().default(""),
    color: z.string().default("#6b7a8f"),
    enabled: z.boolean().optional(),
    wakesOnDucks: z.boolean().optional(),
    wakesDucks: z.boolean().optional(),
    driver: z.string().min(1).optional(),
    instructions: z.string(),
    replyStyle: z.string().optional(),
    model: ModelRefSchema.optional(),
    blind: z.boolean().default(false),
    skills: z.array(z.string()).default([]),
    capabilities: z
      .array(z.union([z.string().min(1), GrantedCapabilitySchema.partial({ config: true })]))
      .default([]),
    caresAbout: z.array(z.string()).default([]),
    routines: z.array(RoutineSchema).default([]),
    tabs: DuckTabsSchema.default({ names: {} }),
    limits: DuckLimitsSchema.partial().default({}),
  })
  .strict()
export type DuckDefinition = z.infer<typeof DuckDefinitionSchema>

/** The spec a definition stands for; `id` is the one the definition names, else the caller's (§3). */
export function duckFromDefinition(
  definition: DuckDefinition,
  fallbackId: string,
  origin: DuckSpec["origin"],
): DuckSpec {
  const { id, capabilities, limits, ...rest } = definition
  return DuckSpecSchema.parse({
    ...rest,
    id: id ?? fallbackId,
    origin,
    capabilities: capabilities.map((grant) =>
      typeof grant === "string" ? { id: grant, config: {} } : { id: grant.id, config: grant.config ?? {} },
    ),
    limits: {
      ...DEFAULT_DUCK_LIMITS,
      ...limits,
      compaction: { ...DEFAULT_DUCK_LIMITS.compaction, ...limits.compaction },
    },
  })
}

/**
 * What a driver receives. A code duck receives the same input a model duck
 * would and returns parts; it calls no model and spends no tokens (§3).
 */
export interface DuckInput {
  spec: DuckSpec
  roomId: string
  conversationId: string
  /** The routine's or the event's instruction. */
  instruction: string
  /** The room digest a blind duck does not receive (§3). */
  digest: string
  /** The pictures of the message this duck was sent, as `turnPictures` in the core decides. */
  pictures: readonly TurnPicture[]
  blind: boolean
}

/**
 * What the turn says to the agent in its own message: the instruction, and the room's digest for a
 * duck that is shown it (§3). Every driver that brings its own loop opens with this text, so the
 * one rule for how a turn reads lives here rather than in each of them.
 */
export function turnText(input: Pick<DuckInput, "blind" | "digest" | "instruction">): string {
  return input.blind || input.digest === "" ? input.instruction : `${input.digest}\n\n${input.instruction}`
}

/** How a duck runs: the bundled model loop, or code a plugin registers (§2, §3). */
/** What a code driver answers to hand its turn to the model (§3). */
export const PASS_TO_MODEL: unique symbol = Symbol("pass-to-model")

export interface DuckDriver {
  id: string
  /**
   * The parts the duck posts. A code driver that has decided this turn needs a model after all
   * answers `PASS_TO_MODEL`, and the turn goes on as a model duck's would, with the spec's own
   * instructions, tools and model.
   */
  run(input: DuckInput): Promise<MessagePart[] | typeof PASS_TO_MODEL>
  /** Opt in only when the driver can keep one turn out of logs, storage and resume state. */
  transient?(turn: TransientHarnessTurn): Promise<TransientDriver>
}

/** Protected calls reach the owning browser. There is no live progress or mounted filesystem. */
export type TransientHarnessTurn = Pick<HarnessTurn, "system" | "tools" | "model" | "call"> & {
  signal: AbortSignal
}

/** One isolated run. Only returned text parts are public. Close releases all in-memory state. */
export interface TransientDriver extends Pick<DuckDriver, "run"> {
  close(): Promise<void>
}

/** Only serializable contributions appear in a registration header. */
const key = z.string().min(1).refine((value) => value.trim() === value).refine((value) => !Object.hasOwn(Object.prototype, value)
  && value !== "prototype", "Choose a distinct contribution name")

/** A module owns the mapping from a legacy tab type to one of its grant settings. */
export const PageTitleRuleSchema = z.object({ type: key, path: z.array(key).min(1) })
export type PageTitleRule = z.infer<typeof PageTitleRuleSchema>

export function settingAt(value: unknown, path: readonly string[]): unknown {
  for (const key of path) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined
    value = (value as Record<string, unknown>)[key]
  }
  return value
}

/** Copy only the edited path. Never replace an opaque intermediate value. */
export function withSetting(value: unknown, path: readonly string[], next: unknown): unknown {
  const [key, ...rest] = path
  if (key === undefined) return next
  if (value !== undefined && (!value || typeof value !== "object" || Array.isArray(value))) return value
  const copy: Record<string, unknown> = { ...value }
  const child = withSetting(settingAt(value, [key]), rest, next)
  if (child === undefined) delete copy[key]
  else return { ...copy, [key]: child }
  return copy
}

export const CapabilityContributionsSchema = z.object({
  actions: z.array(key).optional(),
  groups: z.array(z.object({ id: key, title: key, fields: z.array(key).min(1) })).optional(),
  settingsEditor: key.optional(),
  panels: z.array(z.object({ id: key, title: key, view: key, order: z.number().int().optional() })).optional(),
  editorExtensions: z.array(key).optional(),
  pageTitles: z.array(PageTitleRuleSchema).optional(),
})

export type CapabilityContributions = z.infer<typeof CapabilityContributionsSchema>

/** A package of tools, a prompt section and optionally tab types (§3). */
export interface Capability extends CapabilityContributions {
  id: string
  /** The one line a duck's sheet shows for it (§3, §11). */
  description: string
  /**
   * Its own config, as the schema the sheet builds a form from (§3, §11). The
   * core converts it to JSON Schema for the wire, so the app knows no
   * capability's fields in advance.
   */
  configSchema: z.ZodTypeAny
  /** Top-level config fields safe to publish and edit as defaults without a browser session. */
  publicSettings?: readonly string[]
  /**
   * Its tools; §5 lists every one the app ships. They register through the
   * capability alone — a plugin does not also list them flat as `tools` (§2).
   */
  tools: Tool[]
  /** Logical folders requested by an active grant. Only the host assigns physical paths. */
  mounts?: readonly (typeof WORK_MOUNT | typeof HOME_MOUNT)[]
  /**
   * What the duck is told it can do: one text for every duck, or a function of
   * the config this duck granted the capability (§3). The core resolves it once
   * per duck with its own config, so a capability whose prompt depends on what
   * the duck configured — the sites it may show, the renderer it draws with —
   * reads that config here rather than shipping one text for everybody.
   */
  promptSection: CapabilityPrompt
  /** The tab types a duck holding it may own (§6). */
  tabTypes?: string[]
  replay: "real" | "recorded" | "refused"
}

/** A capability's prompt section: one text, or the text a duck's own config shapes (§3). */
export type CapabilityPrompt = string | ((config: unknown) => string)

/** The prompt text one grant of a capability gives a duck (§3). */
export function capabilityPrompt(capability: Capability, config: unknown): string {
  return typeof capability.promptSection === "function"
    ? capability.promptSection(config)
    : capability.promptSection
}

/** Who wrote a memory: the person, in the duck's sheet, or the duck, with its `memory` tools. */
export const MemorySourceSchema = z.enum(["manual", "learned"])
export type MemorySource = z.infer<typeof MemorySourceSchema>

/** One short fact a duck keeps, in `duck-memory/<duckId>` (§3, §12). */
export const MemoryEntrySchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  /** When it was written, or last rewritten. */
  at: z.number().int().nonnegative(),
  source: MemorySourceSchema,
})
export type MemoryEntry = z.infer<typeof MemoryEntrySchema>

/** The duck's memories: a versioned document, outside the conversation (§3). */
export const DuckMemorySchema = z.object({
  duckId: z.string().min(1),
  entries: z.array(MemoryEntrySchema),
})
export type DuckMemory = z.infer<typeof DuckMemorySchema>

/** The duck's spend, in its own document at `duck-budget/<duckId>` (§3, §11). */
export const DuckBudgetSchema = z.object({
  duckId: z.string().min(1),
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
})
export type DuckBudget = z.infer<typeof DuckBudgetSchema>

/**
 * Whether a duck joins a new channel by itself (§3): on unless it was switched off. A dropped duck
 * stays in the library and in the channels it is already in.
 */
export function isEnabled(spec: Pick<DuckSpec, "enabled">): boolean {
  return spec.enabled !== false
}

/**
 * Whether one duck wakes on what another posts (§3, §4): the listener asked to hear other ducks,
 * and the speaker lets its messages wake them. Both are off until set, so ducks do not answer each
 * other by default. This is the one rule.
 */
export function hearsDuck(
  listener: Pick<DuckSpec, "id" | "wakesOnDucks">,
  speaker: Pick<DuckSpec, "id" | "wakesDucks">,
): boolean {
  return listener.id !== speaker.id && listener.wakesOnDucks === true && speaker.wakesDucks === true
}

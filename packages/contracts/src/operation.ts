import { z } from "zod"

import { DebugSnapshotSchema } from "./debug"
import { DuckSpecSchema, MemoryEntrySchema } from "./duck"
import { TurnStepSchema } from "./engine"
import {
  DuckExportSchema,
  DuckImportSchema,
  ExpectedDuckVersionSchema,
  InstalledSkillSchema,
  InstallReportSchema,
  MarketEntrySchema,
  MarketInspectionSchema,
  MarketQuerySchema,
  MarketTargetSchema,
} from "./market"
import { LogEpochSchema, MessageRefSchema, MessageSchema } from "./message"
import {
  FoundProviderSchema,
  ProviderCatalogSchema,
  ProviderVersionSchema,
  RegistryEntrySchema,
} from "./provider"
import {
  ChangeRecordSchema,
  PageUpdateSchema,
  RoomLayoutUpdateSchema,
  PathChoiceSchema,
  RoomSchema,
  WatchTreeSchema,
} from "./room"
import { SaveRunReplySchema, SaveRunSchema, SaveTargetsReplySchema } from "./save"
import { SettingsSchema, SettingsWriteSchema } from "./settings"
import {
  SurfaceActionOutcomeSchema,
  SurfaceActionSchema,
  SurfaceCommentSchema,
  SurfaceReadReplySchema,
  SurfaceSchema,
} from "./surface"
import { ReactionRecordSchema, ReplayResultSchema, ResolvedPromptSchema } from "./workshop"
import {
  FileReadReplySchema, FileWriteReplySchema, WorkspaceChangeSchema, WorkspaceDirectorySchema,
  WorkspaceEntrySchema, WorkspaceLibrarySchema, WorkspaceSchema,
} from "./workspace"

export const SurfaceClientSchema = z.enum(["web", "cli", "mcp"])
export type SurfaceClient = z.infer<typeof SurfaceClientSchema>
export const EffectSchema = z.enum(["read", "write", "interactive"])

export interface OperationDefinition<I = unknown, O = unknown> {
  description: string
  input: z.ZodType<I>
  output: z.ZodType<O>
  effect: z.infer<typeof EffectSchema>
  expose: readonly SurfaceClient[]
  /** Default to ordered commands. Keyed work serializes by one validated input field. */
  execution?: "ordered" | "parallel" | "control" | { key: string }
  browserOnly?: boolean
  /** Ordered string fields accepted directly on the command line. */
  positionals?: readonly string[]
}

export const OperationInfoSchema = z.object({
  id: z.string().regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/),
  description: z.string().min(1),
  effect: EffectSchema,
  inputSchema: z.record(z.string(), z.unknown()),
  positionals: z.array(z.string().min(1)).optional(),
})
export type OperationInfo = z.infer<typeof OperationInfoSchema>

export function describeOperation(id: string, definition: OperationDefinition): OperationInfo {
  const { description, input, effect } = definition
  const info = OperationInfoSchema.parse({
    id,
    description,
    effect,
    ...(definition.positionals ? { positionals: definition.positionals } : {}),
    inputSchema: z.toJSONSchema(input, { io: "input" }),
  })
  if (definition.expose.includes("mcp") && info.inputSchema.type !== "object") {
    throw new Error(`${id} requires object input for MCP`)
  }
  if (info.positionals) {
    const fields = info.inputSchema.properties as Record<string, { type?: string }> | undefined
    if (
      new Set(info.positionals).size !== info.positionals.length ||
      info.positionals.some((key) => fields?.[key]?.type !== "string")
    ) {
      throw new Error(`${id} needs distinct string fields for CLI arguments`)
    }
  }
  return info
}

/** The listener supplies this evidence. The wire handshake cannot choose it. */
export type SocketSource =
  | { transport: "web"; appOrigin: boolean }
  | { transport: "pipe"; token: string }

export const PrivateEventSchema = z.strictObject({
  pluginId: z.string().min(1),
  type: z.enum(["plugin.request", "plugin.cancel"]),
  payload: z.unknown(),
})
export type PrivateEvent = z.infer<typeof PrivateEventSchema>

/** Issued by the host only to an authenticated browser on the app origin. */
export interface BrowserSender {
  readonly id: string
  readonly transport: "web"
  readonly signal: AbortSignal
  send(event: PrivateEvent): void
}

export interface InvocationContext {
  readonly sender?: BrowserSender
  readonly surface: SurfaceClient
  readonly id?: string
  readonly signal?: AbortSignal
}

export type OperationPolicy = (
  id: string,
  definition: OperationDefinition,
  surface: SurfaceClient,
) => boolean

export const localPolicy: OperationPolicy = (_, operation, surface) =>
  operation.expose.includes(surface) && (surface !== "mcp" || operation.effect === "read")

function group<const Owner extends "core" | "plugin">(
  owner: Owner,
  effect: OperationDefinition["effect"],
  ...expose: SurfaceClient[]
) {
  return <I extends z.ZodType, O extends z.ZodType>(
    description: string,
    input: I,
    output: O,
    positionals?: (keyof z.infer<I> & string)[],
  ) => ({
    owner,
    description,
    input,
    output,
    effect,
    expose,
    positionals,
  })
}

const query = group("core", "read", "web", "cli")
const write = group("core", "write", "web", "cli")
const webWrite = group("core", "write", "web")
const shared = group("core", "read", "web", "cli", "mcp")
const interactive = group("core", "interactive", "web")
const pluginQuery = group("plugin", "read", "web", "cli")
const pluginWrite = group("plugin", "write", "web", "cli")

/** Public names, validation and client types all come from these entries. */
export const operations = {
  "room.list": shared(
    "List rooms and their duck rosters",
    z.object({}),
    z.object({ rooms: z.array(RoomSchema) }),
  ),
  "duck.list": shared(
    "List duck IDs and names",
    z.object({}),
    z.object({ ducks: z.array(DuckSpecSchema.pick({ id: true, name: true })) }),
  ),
  "message.list": query(
    "Read messages following an optional cursor",
    z.object({
      roomId: z.string().min(1),
      after: z.string().optional(),
      limit: z.number().int().positive().max(500).optional(),
    }),
    z.object({ messages: z.array(MessageSchema) }),
    ["roomId"],
  ),
  "room.create": write(
    "Create a room with optional duck IDs",
    z.object({
      name: z.string().min(1),
      duckIds: z.array(z.string().min(1)).optional(),
    }),
    RoomSchema,
    ["name"],
  ),
  "room.open": interactive(
    "Open a room and mark it read",
    z.object({ roomId: z.string().min(1) }),
    z.null(),
  ),
  "room.read": write("Mark a room as read", z.object({ roomId: z.string().min(1) }), z.null()),
  "room.delete": write(
    "Delete a room and its chat data",
    z.object({ roomId: z.string().min(1) }),
    z.null(),
  ),
  "room.clear": write(
    "Clear messages and reset conversations",
    z.object({ roomId: z.string().min(1) }),
    z.null(),
  ),
  "room.layout.set": webWrite(
    "Save the wide panel arrangement for this room",
    RoomLayoutUpdateSchema,
    z.object({ revision: z.number().int().positive() }),
  ),
  "room.roster.add": write(
    "Add a duck to a room",
    z.object({ roomId: z.string().min(1), duckId: z.string().min(1) }),
    RoomSchema,
  ),
  "room.roster.remove": write(
    "Remove a duck from a room",
    z.object({ roomId: z.string().min(1), duckId: z.string().min(1) }),
    RoomSchema,
  ),
  "message.post": { execution: { key: "roomId" }, ...write(
    "Post a message and wake matching ducks",
    z.object({
      roomId: z.string().min(1),
      text: z.string(),
      threadRoot: z.string().min(1).optional(),
      refs: z.array(MessageRefSchema).optional(),
      sendId: z.uuid().optional(),
      logEpoch: LogEpochSchema.optional(),
      contextId: z.string().min(1).optional(),
      ticket: z.string().min(1).optional(),
    }).refine(({ sendId, logEpoch, contextId, ticket }) =>
      (sendId === undefined) === (logEpoch === undefined)
      && (contextId === undefined || sendId !== undefined)
      && (ticket === undefined || contextId !== undefined)),
    z.strictObject({ messageId: z.string().min(1), logEpoch: LogEpochSchema }).nullable(),
    ["roomId", "text"],
  ) },
  "surface.action": write("Run a surface action", SurfaceActionSchema, SurfaceActionOutcomeSchema),
  "surface.comment": write("Comment on a surface", SurfaceCommentSchema, z.null()),
  "surface.list": shared(
    "List published surfaces in a room",
    z.object({ roomId: z.string().min(1) }),
    z.object({ surfaces: z.array(SurfaceSchema) }),
  ),
  "surface.read": shared(
    "Read a surface by id and optional version",
    z.object({
      surfaceId: z.string().min(1),
      version: z.number().int().nonnegative().optional(),
    }),
    SurfaceReadReplySchema,
  ),
  "surface.versions": shared(
    "List published surface versions",
    z.object({ surfaceId: z.string().min(1) }),
    z.object({ versions: z.array(SurfaceSchema) }),
  ),
  "files.complete": query(
    "Complete a filesystem path",
    z.object({ prefix: z.string() }),
    z.object({ choices: z.array(PathChoiceSchema) }),
  ),
  "files.pick": interactive(
    "Open the system file picker",
    z.object({ roomId: z.string().min(1) }),
    z.object({ paths: z.array(z.string()) }),
  ),
  "workspace.list": query("List local workspaces and connected channels", z.object({}), WorkspaceLibrarySchema),
  "workspace.open": write(
    "Connect a saved folder or an individual file to a channel",
    z.object({
      path: z.string().min(1),
      kind: WorkspaceEntrySchema.shape.kind.optional(),
      roomId: z.string().min(1).optional(),
    }),
    WorkspaceSchema,
  ),
  "workspace.change": write("Update a workspace or channel subscription", WorkspaceChangeSchema, z.null()),
  "workspace.browse": query(
    "List one directory in a workspace or the local picker",
    z.object({
      path: z.string().min(1),
      roomId: z.string().min(1).optional(),
      offset: z.number().int().nonnegative().optional(),
      hidden: z.boolean().optional(),
      picker: WorkspaceEntrySchema.shape.kind.optional(),
    }),
    WorkspaceDirectorySchema,
  ),
  "workspace.mkdir": write(
    "Create a folder in a connected workspace",
    z.object({ roomId: z.string().min(1), path: z.string().min(1) }),
    z.null(),
  ),
  "workspace.move": write(
    "Rename or move a file within a connected workspace",
    z.object({ roomId: z.string().min(1), path: z.string().min(1), to: z.string().min(1) }),
    z.null(),
  ),
  "workspace.remove": write(
    "Remove one file or empty directory from a connected workspace",
    z.object({ roomId: z.string().min(1), path: z.string().min(1) }),
    z.null(),
  ),
  "file.read": query(
    "Read a file in this channel",
    z.object({ roomId: z.string().min(1), path: z.string().min(1) }),
    FileReadReplySchema,
  ),
  "file.write": write(
    "Write a file in this channel",
    z.object({
      roomId: z.string().min(1),
      path: z.string().min(1),
      text: z.string(),
      expected: z.string().nullable().optional(),
    }),
    FileWriteReplySchema,
  ),
  "watch.get": query(
    "Read the watched file tree",
    z.object({ roomId: z.string().min(1) }),
    WatchTreeSchema,
  ),
  "page.update": write("Update a page", PageUpdateSchema, z.null()),
  "watch.set": write(
    "Replace watched paths",
    z.object({ roomId: z.string().min(1), paths: z.array(z.string().min(1)) }),
    z.null(),
  ),
  "duck.save": write(
    "Create or update a duck",
    z.object({
      duckId: z.string().min(1),
      spec: DuckSpecSchema,
      expectedVersion: ExpectedDuckVersionSchema,
    }),
    z.null(),
  ),
  "duck.versions": shared(
    "List saved versions of a duck",
    z.object({ duckId: z.string().min(1) }),
    z.object({ versions: z.array(z.number()) }),
  ),
  "duck.rollback": write(
    "Restore a previous duck version",
    z.object({
      duckId: z.string().min(1),
      version: z.number().int().positive(),
      expectedVersion: z.number().int().positive(),
    }),
    z.object({ spec: DuckSpecSchema, version: z.number().int().positive() }),
  ),
  "duck.memory.set": write(
    "Replace duck memories",
    z.object({ duckId: z.string().min(1), entries: z.array(MemoryEntrySchema) }),
    z.null(),
  ),
  "duck.export": pluginQuery(
    "Export a duck definition",
    z.object({ duckId: z.string().min(1) }),
    DuckExportSchema,
  ),
  "duck.import": pluginWrite("Import a duck", DuckImportSchema, z.object({ duckId: z.string() })),
  "skill.create": pluginWrite(
    "Create a local skill",
    z.object({ name: z.string().min(1), description: z.string() }),
    InstalledSkillSchema,
  ),
  "skill.list": pluginQuery(
    "List installed skills",
    z.object({}),
    z.object({ skills: z.array(InstalledSkillSchema) }),
  ),
  "market.list": query(
    "Search marketplace entries",
    MarketQuerySchema,
    z.object({ entries: z.array(MarketEntrySchema) }),
  ),
  "market.inspect": query("Inspect an entry or link", MarketTargetSchema, MarketInspectionSchema),
  "market.install": write("Install a marketplace entry", MarketTargetSchema, InstallReportSchema),
  "market.uninstall": write(
    "Uninstall a marketplace entry",
    z.object({ entryId: z.string().min(1) }),
    z.null(),
  ),
  "market.update": write(
    "Update a marketplace entry",
    z.object({ entryId: z.string().min(1), expectedVersion: ExpectedDuckVersionSchema.optional() }),
    InstallReportSchema,
  ),
  "prompt.resolve": query(
    "Resolve a duck prompt",
    z.object({
      duckId: z.string().min(1),
      roomId: z.string().min(1).optional(),
    }),
    ResolvedPromptSchema,
  ),
  "replay.list": query(
    "List recorded changes",
    z.object({ roomId: z.string().min(1) }),
    z.object({ changes: z.array(ChangeRecordSchema) }),
  ),
  "replay.run": write(
    "Replay a change in isolation",
    z.object({
      duckId: z.string().min(1),
      changeId: z.string().min(1),
      spec: DuckSpecSchema.optional(),
    }),
    ReplayResultSchema,
  ),
  "reactions.list": query(
    "List duck reactions",
    z.object({
      roomId: z.string().min(1),
      eventId: z.string().min(1).optional(),
    }),
    z.object({ records: z.array(ReactionRecordSchema) }),
  ),
  "message.steps": query(
    "Inspect the steps behind a message",
    z.object({ roomId: z.string().min(1), messageId: z.string().min(1) }),
    z.object({ steps: z.array(TurnStepSchema) }),
  ),
  "debug.snapshot": query("Inspect live agent state", z.object({}), DebugSnapshotSchema),
  "routine.run": write(
    "Run a duck routine",
    z.object({ duckId: z.string().min(1), routineId: z.string().min(1) }),
    z.null(),
  ),
  "settings.get": group("core", "read", "web")("Read settings", z.object({}), SettingsSchema),
  "settings.set": group("core", "write", "web")(
    "Replace settings and optionally update a key",
    SettingsWriteSchema,
    z.null(),
  ),
  "providers.list": query("List providers and models", z.object({}), ProviderCatalogSchema),
  "providers.scan": query(
    "Scan for local providers",
    z.object({}),
    z.object({ providers: z.array(FoundProviderSchema) }),
  ),
  "providers.registry.search": query(
    "Find provider packages",
    z.object({ query: z.string() }),
    z.object({ entries: z.array(RegistryEntrySchema) }),
  ),
  "providers.registry.install": write(
    "Install a provider package",
    z.object({ source: z.string().min(1), entryId: z.string().min(1) }),
    z.null(),
  ),
  "providers.registry.remove": write(
    "Remove a provider package",
    z.object({ source: z.string().min(1), entryId: z.string().min(1) }),
    z.null(),
  ),
  "providers.restart": write(
    "Restart providers",
    z.object({ providerId: z.string().min(1).optional() }),
    z.null(),
  ),
  "providers.checkUpdate": query(
    "Check for a provider update",
    z.object({ providerId: z.string().min(1) }),
    ProviderVersionSchema,
  ),
  "save.targets": shared("List available save targets", z.object({}), SaveTargetsReplySchema),
  "save.run": write("Save a message or surface", SaveRunSchema, SaveRunReplySchema),
} satisfies Record<string, OperationDefinition & { owner: "core" | "plugin" }>

export type OperationName = keyof typeof operations
export type PluginCommandName = {
  [K in OperationName]: (typeof operations)[K]["owner"] extends "plugin" ? K : never
}[OperationName]
export const AuthSchema = z.object({
  token: z.string().min(1),
  surface: SurfaceClientSchema.optional(),
})
export const COMMAND_PAYLOAD_SCHEMAS = {
  auth: AuthSchema,
  ...(Object.fromEntries(Object.entries(operations).map(([id, op]) => [id, op.input])) as {
    [K in OperationName]: (typeof operations)[K]["input"]
  }),
}
export type CommandName = keyof typeof COMMAND_PAYLOAD_SCHEMAS
export const COMMAND_NAMES = Object.keys(COMMAND_PAYLOAD_SCHEMAS) as CommandName[]
export const CommandNameSchema = z.enum(COMMAND_NAMES)
export type CoreCommandName = Exclude<CommandName, PluginCommandName>
export const CORE_COMMAND_NAMES = COMMAND_NAMES.filter(
  (id): id is CoreCommandName => id === "auth" || operations[id].owner === "core",
)
export const CoreCommandNameSchema = z.enum(CORE_COMMAND_NAMES)
export type CommandPayloads = { [K in CommandName]: z.infer<(typeof COMMAND_PAYLOAD_SCHEMAS)[K]> }
export type CommandReplies = { auth: null } & {
  [K in OperationName]: z.infer<(typeof operations)[K]["output"]>
}

export type OperationResult<T = unknown> =
  | { ok: true; payload: T }
  | { ok: false; error: { code: string; message: string } }

export interface OperationClient {
  describe(): Promise<OperationInfo[]>
  invoke(id: string, input: unknown, signal?: AbortSignal): Promise<OperationResult>
  close(): void | Promise<void>
}

/** Plugins supply both schemas when introducing an operation outside the bundled set. */
export interface DefineOperation<Release = void> {
  <I, O>(
    id: string,
    definition: OperationDefinition<I, O>,
    handler: (input: I, context: InvocationContext) => O | Promise<O>,
  ): Release
}

export const PRIVATE_EVENT = "plugin.private"
export const CANCEL = "operation.cancel"
export const CancellationSchema = z.strictObject({ id: z.string().min(1) })
export const INVOKE = "operation.invoke"
export const DESCRIBE = "operation.describe"
export const InvocationSchema = z.object({ id: z.string().min(1), input: z.unknown() })

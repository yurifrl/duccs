import { z } from "zod"

import { DebugQueueSchema, DebugSnapshotSchema } from "./debug"
import { CapabilityContributionsSchema, DuckMemorySchema, DuckSpecSchema, ModelRefSchema } from "./duck"
import { TurnStepSchema } from "./engine"
import { MAX_MESSAGE_PICTURES, MAX_PICTURE_BYTES } from "./limits"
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
import { ComposerRefSchema, LogEpochSchema, type MessageRef, MessageRefSchema, MessageSchema } from "./message"
import { PictureIdSchema, PictureSchema } from "./picture"
import {
  FoundProviderSchema,
  ProviderCatalogSchema,
  ProviderSchema,
  ProviderVersionSchema,
  RegistryEntrySchema,
} from "./provider"
import {
  ChangeRecordSchema,
  PageUpdateSchema,
  RoomLayoutUpdateSchema,
  RoomSettingsUpdateSchema,
  PathChoiceSchema,
  RoomSchema,
  type Tab,
  TabSchema,
  WatchTreeSchema,
} from "./room"
import { RoomSaveRunSchema, SaveRunReplySchema, SaveRunSchema, SaveTargetsReplySchema } from "./save"
import { SettingsKeyWriteSchema, SettingsSchema, SettingsWriteSchema } from "./settings"
import {
  MARKDOWN_TAB_TYPE,
  SurfaceActionOutcomeSchema,
  SurfaceActionSchema,
  SurfaceCommentSchema,
  SurfaceReadReplySchema,
  SurfaceSchema,
} from "./surface"
import { ReactionRecordSchema, ReplayResultSchema, ResolvedPromptSchema } from "./workshop"
import {
  FileReadReplySchema, FileWriteReplySchema, LibraryFileSchema, WorkspaceChangeSchema, WorkspaceDirectorySchema,
  WorkspaceEntrySchema, WorkspaceLibrarySchema, WorkspaceLinkChangeSchema, WorkspaceSchema,
} from "./workspace"

export const SurfaceClientSchema = z.enum(["web", "cli", "mcp", "tui"])
export type SurfaceClient = z.infer<typeof SurfaceClientSchema>
export const EffectSchema = z.enum(["read", "write", "interactive"])

export interface OperationDefinition<I = unknown, O = unknown> {
  description: string
  input: z.ZodType<I>
  /** Narrow a caller's input for both discovery and dispatch, retaining one handler. */
  inputBySurface?: Partial<Record<SurfaceClient, z.ZodType<I>>>
  output: z.ZodType<O>
  /** Project trusted handler results before either wire path can send them. */
  outputBySurface?: Partial<Record<SurfaceClient, z.ZodType<O>>>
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
  | { transport: "web"; appOrigin: boolean; authentication?: { surface: "web" | "cli"; token: string } }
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

/** The local terminal accepts only explicitly exposed built-ins. Plugins cannot expand its scope. */
export const localPolicy: OperationPolicy = (id, operation, surface) =>
  operation.expose.includes(surface)
  && (surface !== "tui" || (Object.hasOwn(operations, id) && operations[id as OperationName] === operation))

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

// An agent on MCP can do what a person at the command line can, writes included. The exception is
// an operation whose input is a choice between shapes: an MCP tool takes one object, so those
// name their surfaces themselves and leave MCP out.
const query = group("core", "read", "web", "cli", "mcp")
const write = group("core", "write", "web", "cli", "mcp")
const libraryQuery = group("core", "read", "web", "tui")
const webQuery = group("core", "read", "web")
const webWrite = group("core", "write", "web")
const published = group("core", "read", "web", "cli", "mcp", "tui")
const conversation = group("core", "read", "web", "cli", "mcp", "tui")
const roomWrite = group("core", "write", "web", "cli", "mcp", "tui")
const terminalRead = group("core", "read", "tui")
const roomOutput = { tui: RoomSchema.omit({ layout: true }) }
const providerVersion = ProviderVersionSchema.omit({ installedBy: true })
const providerRow = ProviderSchema.pick({ id: true, name: true, models: true, driver: true, custom: true }).extend({
  status: ProviderSchema.shape.status.pick({ state: true }).transform(({ state }) => ({ state, line: "" })),
  version: providerVersion.optional(),
})
const roomScope = z.object({ roomId: RoomSchema.shape.id.optional() })
const routine = roomScope.extend({ duckId: DuckSpecSchema.shape.id, routineId: z.string().min(1) })
const replay = roomScope.extend({
  duckId: DuckSpecSchema.shape.id, changeId: z.string().min(1), spec: DuckSpecSchema.optional(),
})
const memory = DuckMemorySchema.extend({ expectedVersion: ExpectedDuckVersionSchema.optional() })
const action = SurfaceActionSchema.extend(roomScope.shape)
const comment = SurfaceCommentSchema.extend(roomScope.shape)
const refsOf = <Ref extends z.ZodType<MessageRef>>(ref: Ref) => z.array(ref)
  .refine((refs) => refs.filter(({ kind }) => kind === "picture").length <= MAX_MESSAGE_PICTURES,
    `A message holds at most ${MAX_MESSAGE_PICTURES} pictures.`)
  .optional()
const pictureData = z.base64().min(1).max(Math.ceil(MAX_PICTURE_BYTES / 3) * 4)
const post = z.object({
  roomId: z.string().min(1),
  text: z.string(),
  threadRoot: z.string().min(1).optional(),
  refs: refsOf(MessageRefSchema),
  sendId: z.uuid().optional(),
  logEpoch: LogEpochSchema.optional(),
  contextId: z.string().min(1).optional(),
  ticket: z.string().min(1).optional(),
})
const libraryRoom = roomScope.required().strict()
const libraryRead = libraryRoom.extend({ id: LibraryFileSchema.shape.id })
const libraryEdit = libraryRead.extend({ expectedVersion: LibraryFileSchema.shape.version })
const workspaceScope = roomScope
const workspaceOpen = workspaceScope.extend({ path: z.string().min(1), kind: WorkspaceEntrySchema.shape.kind.optional() })
const workspaceBrowse = workspaceScope.extend({
  path: z.string().min(1),
  offset: z.number().int().nonnegative().optional(),
  hidden: z.boolean().optional(),
  picker: WorkspaceEntrySchema.shape.kind.optional(),
})
const publicSettings = z.strictObject({
  revision: z.string().min(1),
  defaultModel: ModelRefSchema.strict().optional(),
  capabilityDefaults: SettingsSchema.shape.capabilityDefaults,
})
const surfaceRef = z.object({ surfaceId: z.string().min(1), roomId: z.string().min(1).optional() })
const surfaceRead = surfaceRef.extend({ version: z.number().int().nonnegative().optional() })

// Unknown panels disclose their public label only. Only a Markdown tab publishes its body here.
const tabLabel = TabSchema.pick({ id: true, roomId: true, duckId: true, type: true, title: true })
const publicTab: z.ZodType<Tab> = z.union([
  tabLabel.extend({ type: z.literal(MARKDOWN_TAB_TYPE), text: TabSchema.shape.text }),
  tabLabel,
])
const pageLabel = tabLabel.extend({
  pinned: TabSchema.shape.pinned, surfaceId: TabSchema.shape.surfaceId, version: PageUpdateSchema.shape.expectedVersion,
})
const interactive = group("core", "interactive", "web")
const pluginQuery = group("plugin", "read", "web", "cli", "mcp")
const pluginWrite = group("plugin", "write", "web", "cli", "mcp", "tui")
const terminalSkill = InstalledSkillSchema.omit({ source: true, path: true })
  .transform(skill => ({ ...skill, path: `/skills/${skill.name}` }))
const marketEntry = MarketTargetSchema.options[0]
const reviewedEntry = marketEntry.required({ expectedCommit: true }).strict()
function withoutSpec<T extends { spec?: unknown }>({ spec: _spec, ...entry }: T) { return entry }
const terminalReport = InstallReportSchema.transform(withoutSpec)
const providerPackage = z.object({ source: z.string().trim().min(1), entryId: z.string().trim().min(1) })
const providerRestart = z.object({ providerId: z.string().trim().min(1).optional() })

/** Public names, validation and client types all come from these entries. */
export const operations = {
  "room.list": {
    ...published(
      "List channels, then direct messages, with their duck rosters",
      z.object({}),
      z.object({ rooms: z.array(RoomSchema) }),
    ),
    outputBySurface: { tui: z.object({ rooms: z.array(roomOutput.tui) }) },
  },
  "duck.list": published(
    "List duck IDs and names",
    z.object({}),
    z.object({ ducks: z.array(DuckSpecSchema.pick({ id: true, name: true })) }),
  ),
  "message.list": conversation(
    "Read messages following a cursor or the latest page in post order",
    z.object({
      roomId: z.string().min(1),
      after: z.string().optional(),
      before: z.string().min(1).optional(),
      tail: z.boolean().optional(),
      limit: z.number().int().positive().max(500).optional(),
    }).refine(({ tail, after, before }) => tail ? after === undefined && before === undefined : !before || after === undefined),
    z.object({
      messages: z.array(MessageSchema),
      logEpoch: LogEpochSchema.optional(),
      /** Current room activity for a polling terminal, independent of the requested history page. */
      activity: z.array(z.strictObject({
        duckId: DuckSpecSchema.shape.id,
        state: DebugQueueSchema.exclude(["idle"]),
      })).optional(),
    }),
    ["roomId"],
  ),
  "room.create": {
    ...roomWrite(
      "Create a room with optional duck IDs",
      z.object({
        name: z.string().min(1),
        duckIds: z.array(z.string().min(1)).optional(),
      }),
      RoomSchema,
      ["name"],
    ),
    outputBySurface: roomOutput,
  },
  "room.direct.open": {
    ...roomWrite(
      "Open the direct message with a duck, making it the first time",
      z.object({ duckId: DuckSpecSchema.shape.id }),
      RoomSchema,
      ["duckId"],
    ),
    outputBySurface: roomOutput,
  },
  "room.open": interactive(
    "Open a room and mark it read",
    z.object({ roomId: z.string().min(1) }),
    z.null(),
  ),
  "room.read": roomWrite("Mark a room as read", roomScope.required(), z.null()),
  "room.delete": {
    ...roomWrite(
      "Delete a room, preserving files unless their current versions are explicitly selected",
      roomScope.required().extend({
        deleteFiles: z.array(LibraryFileSchema.pick({ id: true, version: true })).optional(),
      }),
      z.null(),
    ),
    inputBySurface: { tui: roomScope.required().strict() },
  },
  "room.clear": roomWrite(
    "Clear messages and reset conversations",
    z.object({ roomId: z.string().min(1) }),
    z.null(),
  ),
  "room.layout.set": webWrite(
    "Save the wide panel arrangement for this room",
    RoomLayoutUpdateSchema,
    z.object({ revision: z.number().int().positive() }),
  ),
  "room.settings.set": {
    ...roomWrite(
      "Change a room's description, how many ducks run at once, and its channel agent",
      RoomSettingsUpdateSchema,
      RoomSchema,
    ),
    outputBySurface: roomOutput,
  },
  "room.roster.add": {
    ...roomWrite("Add a duck to a room", roomScope.required().extend({ duckId: DuckSpecSchema.shape.id }), RoomSchema),
    outputBySurface: roomOutput,
  },
  "room.roster.remove": {
    ...roomWrite("Remove a duck from a room", roomScope.required().extend({ duckId: DuckSpecSchema.shape.id }), RoomSchema),
    outputBySurface: roomOutput,
  },
  "message.post": {
    execution: { key: "roomId" },
    ...roomWrite(
      "Post a message and wake matching ducks",
      post.refine(({ sendId, logEpoch, contextId, ticket }) =>
        (sendId === undefined) === (logEpoch === undefined)
        && (contextId === undefined || sendId !== undefined)
        && (ticket === undefined || contextId !== undefined)),
      z.strictObject({ messageId: z.string().min(1), logEpoch: LogEpochSchema }).nullable(),
      ["roomId", "text"],
    ),
    inputBySurface: {
      tui: post.omit({ ticket: true, contextId: true }).required({ sendId: true, logEpoch: true })
        .extend({ refs: refsOf(ComposerRefSchema) }).strict(),
    },
  },
  // Not `browserOnly`, which caps a request far below one picture.
  "picture.add": {
    ...webWrite(
      "Upload a picture for a message that is not posted yet",
      roomScope.required().extend({ data: pictureData }),
      PictureSchema,
    ),
    execution: "parallel",
  },
  "picture.read": {
    ...webQuery(
      "Read a picture a message in this room holds",
      roomScope.required().extend({ id: PictureIdSchema }),
      PictureSchema.pick({ mediaType: true }).extend({ data: pictureData }),
    ),
    execution: "parallel",
  },
  "surface.action": {
    ...roomWrite("Run a surface action", action, SurfaceActionOutcomeSchema),
    inputBySurface: { tui: action.required().strict() },
    outputBySurface: { tui: SurfaceActionOutcomeSchema.transform(outcome => {
      if (outcome.kind === "answer") return { kind: outcome.kind, value: null }
      if (outcome.kind === "wake") return { ...outcome, input: "" }
      return outcome
    }) },
  },
  "surface.comment": {
    ...roomWrite("Comment on a surface", comment, z.null()),
    inputBySurface: { tui: comment.required().strict() },
  },
  "tab.list": {
    ...terminalRead(
      "List standalone room tabs and editable page labels",
      roomScope.required(),
      z.object({ tabs: z.array(publicTab), pages: z.array(pageLabel).optional() }),
    ),
    execution: "parallel",
  },
  "surface.list": {
    ...published(
      "List published surfaces in a room",
      z.object({ roomId: z.string().min(1) }),
      z.object({ surfaces: z.array(SurfaceSchema) }),
    ),
    execution: "parallel",
  },
  "surface.read": {
    ...published("Read a surface by id and version", surfaceRead, SurfaceReadReplySchema),
    inputBySurface: { tui: surfaceRead.required() },
    execution: "parallel",
  },
  "surface.versions": {
    ...published("List published surface versions", surfaceRef, z.object({ versions: z.array(SurfaceSchema) })),
    inputBySurface: { tui: surfaceRef.required() },
    execution: "parallel",
  },
  "library.list": {
    ...libraryQuery("List files independently of channel membership", z.strictObject({}), z.object({
      files: z.array(LibraryFileSchema),
    })),
    execution: "parallel",
  },
  "library.create": {
    ...webWrite("Create a database file in a channel", libraryRoom.extend({
      name: LibraryFileSchema.shape.name,
    }), LibraryFileSchema),
    execution: "parallel",
  },
  "library.read": {
    ...libraryQuery("Read a file linked to this channel", libraryRead, LibraryFileSchema.extend({ text: z.string() })),
    execution: { key: "id" },
  },
  "library.write": {
    ...webWrite("Autosave a file without notifying the channel", libraryEdit.extend({
      text: z.string(),
    }), LibraryFileSchema),
    execution: { key: "id" },
  },
  "library.link": {
    ...group("core", "write", "web", "tui")("Connect or disconnect a file and a channel", libraryEdit.extend({
      attached: z.boolean(),
    }), LibraryFileSchema),
    execution: { key: "id" },
  },
  "library.delete": {
    ...webWrite("Delete a file from the library and all its channels", libraryEdit.omit({ roomId: true }), z.null()),
    execution: { key: "id" },
  },
  "library.saveAs": {
    ...webWrite("Move a draft to a new local file", libraryEdit.extend({
      path: z.string().min(1),
    }), FileWriteReplySchema),
    execution: { key: "id" },
  },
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
  "workspace.list": {
    ...conversation("List local workspaces and connected channels", workspaceScope, WorkspaceLibrarySchema),
    inputBySurface: { tui: workspaceScope.required().strict() },
  },
  "workspace.open": {
    ...roomWrite("Connect a saved folder or an individual file to a channel", workspaceOpen, WorkspaceSchema),
    inputBySurface: { tui: workspaceOpen.required().strict() },
  },
  "workspace.change": {
    ...group("core", "write", "web", "cli", "tui")("Update a workspace or channel subscription", WorkspaceChangeSchema, z.null()),
    inputBySurface: { tui: WorkspaceLinkChangeSchema },
  },
  "workspace.browse": {
    ...conversation("List one directory in a workspace or the local picker", workspaceBrowse, WorkspaceDirectorySchema),
    inputBySurface: { tui: workspaceBrowse.omit({ picker: true }).required({ roomId: true }).strict() },
  },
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
  "file.read": conversation(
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
  "watch.get": conversation(
    "Read the watched file tree",
    z.object({ roomId: z.string().min(1) }),
    WatchTreeSchema,
  ),
  "page.update": roomWrite("Update a page", PageUpdateSchema, z.null()),
  "watch.set": roomWrite(
    "Replace watched paths",
    z.object({ roomId: z.string().min(1), paths: z.array(z.string().min(1)) }),
    z.null(),
  ),
  "duck.get": conversation(
    "Read a duck definition and the version to use for a safe update",
    z.strictObject({ duckId: DuckSpecSchema.shape.id }),
    z.object({ spec: DuckSpecSchema, version: z.number().int().positive() }).nullable(),
    ["duckId"],
  ),
  "duck.save": roomWrite(
    "Create or update a duck",
    z.object({
      duckId: z.string().min(1),
      spec: DuckSpecSchema,
      expectedVersion: ExpectedDuckVersionSchema,
      grantChanges: z.array(z.string().min(1)).optional(),
    }),
    z.null(),
  ),
  "duck.versions": published(
    "List saved versions of a duck",
    z.object({ duckId: z.string().min(1) }),
    z.object({ versions: z.array(z.number()) }),
  ),
  "duck.rollback": roomWrite(
    "Restore a previous duck version",
    z.object({
      duckId: z.string().min(1),
      version: z.number().int().positive(),
      expectedVersion: z.number().int().positive(),
    }),
    z.object({ spec: DuckSpecSchema, version: z.number().int().positive() }),
  ),
  "duck.memory.get": terminalRead(
    "Read a duck's saved memories and revision",
    DuckMemorySchema.pick({ duckId: true }).strict(),
    DuckMemorySchema.extend({ version: ExpectedDuckVersionSchema }),
  ),
  "duck.memory.set": {
    ...roomWrite("Replace duck memories", memory, z.null()),
    inputBySurface: { tui: memory.required().strict() },
  },
  "duck.export": pluginQuery(
    "Export a duck definition",
    z.object({ duckId: z.string().min(1) }),
    DuckExportSchema,
  ),
  "duck.import": group("plugin", "write", "web", "cli")("Import a duck", DuckImportSchema, z.object({ duckId: z.string() })),
  "skill.create": {
    ...pluginWrite("Create a local skill", z.object({ name: z.string().min(1), description: z.string() }), InstalledSkillSchema),
    outputBySurface: { tui: terminalSkill },
  },
  "skill.list": {
    ...group("plugin", "read", "web", "cli", "tui")(
      "List installed skills", z.object({}), z.object({ skills: z.array(InstalledSkillSchema) }),
    ),
    outputBySurface: { tui: z.object({ skills: z.array(terminalSkill) }) },
  },
  "market.list": {
    ...conversation("Search marketplace entries", MarketQuerySchema, z.object({ entries: z.array(MarketEntrySchema) })),
    // Source URLs may contain credentials. Inspection resolves the entry on the host by ID.
    outputBySurface: { tui: z.object({ entries: z.array(MarketEntrySchema.transform(({ starterDuck: _duck, source, ...entry }) =>
      ({ ...entry, source: { git: "redacted", ref: source.ref } }))) }) },
  },
  "market.inspect": {
    ...group("core", "read", "web", "cli", "tui")("Inspect an entry or link", MarketTargetSchema, MarketInspectionSchema),
    inputBySurface: { tui: marketEntry.pick({ entryId: true }).strict() },
    outputBySurface: { tui: MarketInspectionSchema.transform(withoutSpec) },
  },
  "market.install": {
    ...group("core", "write", "web", "cli", "tui")("Install a marketplace entry", MarketTargetSchema, InstallReportSchema),
    inputBySurface: { tui: reviewedEntry },
    outputBySurface: { tui: terminalReport },
  },
  "market.uninstall": {
    ...roomWrite("Uninstall a marketplace entry", marketEntry.omit({ expectedVersion: true }), z.null()),
    inputBySurface: { tui: reviewedEntry.omit({ expectedVersion: true }) },
  },
  "market.update": {
    ...roomWrite("Update a marketplace entry", marketEntry, InstallReportSchema),
    inputBySurface: { tui: reviewedEntry },
    outputBySurface: { tui: terminalReport },
  },
  "prompt.resolve": conversation(
    "Resolve a duck prompt",
    z.object({
      duckId: z.string().min(1),
      roomId: z.string().min(1).optional(),
    }),
    ResolvedPromptSchema,
  ),
  "replay.list": {
    ...conversation("List recorded changes", roomScope.required(), z.object({ changes: z.array(ChangeRecordSchema) })),
    outputBySurface: { tui: z.object({ changes: z.array(ChangeRecordSchema.omit({ diff: true })) }) },
  },
  "replay.run": {
    ...roomWrite("Replay a change in isolation", replay, ReplayResultSchema),
    inputBySurface: { tui: replay.omit({ spec: true }).required().strict() },
    outputBySurface: { tui: ReplayResultSchema.transform(result => ({
      ...result, parts: result.parts.filter(part => part.type === "text"),
    })) },
  },
  "reactions.list": conversation(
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
  "routine.run": {
    ...roomWrite("Run a duck routine", routine, z.null()),
    inputBySurface: { tui: routine.required().strict() },
  },
  "settings.public": group("core", "read", "tui")(
    "Read public defaults and editable capability fields",
    z.strictObject({}),
    publicSettings.extend({
      models: z.array(ModelRefSchema),
      capabilityIds: z.array(z.string().min(1)).optional(),
      capabilities: z.array(CapabilityContributionsSchema.pick({ groups: true }).extend({
        id: z.string().min(1), description: z.string(), configSchema: z.record(z.string(), z.unknown()),
      })),
    }),
  ),
  "settings.update": group("core", "write", "tui")("Save public defaults at a known revision", publicSettings, z.null()),
  "settings.get": group("core", "read", "web")("Read settings", z.object({}), SettingsSchema),
  "settings.set": group("core", "write", "web")(
    "Replace settings and optionally update a key",
    SettingsWriteSchema,
    z.null(),
  ),
  "providers.key.set": {
    ...webWrite("Save, replace or remove a provider API key", SettingsKeyWriteSchema, z.null()),
    browserOnly: true,
  },
  "providers.list": {
    ...conversation("List providers and models", z.object({}), ProviderCatalogSchema),
    outputBySurface: { tui: ProviderCatalogSchema.extend({ providers: z.array(providerRow) }) },
  },
  "providers.scan": {
    ...conversation("Scan for local providers", z.object({}), z.object({ providers: z.array(FoundProviderSchema) })),
    outputBySurface: { tui: z.object({ providers: z.array(FoundProviderSchema.omit({ line: true })
      .transform(found => ({ ...found, line: "" }))) }) },
  },
  "providers.registry.search": conversation(
    "Find provider packages",
    z.object({ query: z.string() }),
    z.object({ entries: z.array(RegistryEntrySchema) }),
  ),
  "providers.registry.install": {
    ...roomWrite("Install a provider package", providerPackage, z.null()),
    inputBySurface: { tui: providerPackage.strict() },
  },
  "providers.registry.remove": {
    ...roomWrite("Remove a provider package", providerPackage, z.null()),
    inputBySurface: { tui: providerPackage.strict() },
  },
  "providers.restart": {
    ...roomWrite("Restart providers", providerRestart, z.null()),
    inputBySurface: { tui: providerRestart.required().strict() },
  },
  "providers.checkUpdate": {
    ...conversation("Check for a provider update", z.object({ providerId: z.string().min(1) }), ProviderVersionSchema),
    outputBySurface: { tui: providerVersion },
  },
  "save.targets": published("List available save targets", z.object({}), SaveTargetsReplySchema),
  "save.run": {
    ...roomWrite("Save a message or surface", SaveRunSchema, SaveRunReplySchema),
    inputBySurface: { tui: RoomSaveRunSchema },
  },
} satisfies Record<string, OperationDefinition & { owner: "core" | "plugin" }>

export type OperationName = keyof typeof operations
export type PluginCommandName = {
  [K in OperationName]: (typeof operations)[K]["owner"] extends "plugin" ? K : never
}[OperationName]
/** Protocol support advertised in snapshots and requested by clients without an event stream. */
export const SessionFeaturesSchema = z.object({
  operations: z.boolean().optional(),
  cancellation: z.boolean().optional(),
})
export type SessionFeatures = z.infer<typeof SessionFeaturesSchema>
export const AuthSchema = z.object({
  token: z.string().min(1),
  surface: SurfaceClientSchema.optional(),
  features: z.boolean().optional(),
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
export type CommandReplies = { auth: SessionFeatures | null } & {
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

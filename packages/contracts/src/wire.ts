import { z } from "zod"
import { DocumentEnvelopeSchema } from "./documents"
import { DuckSpecSchema, MemoryEntrySchema } from "./duck"
import { WIRE_VERSION } from "./limits"
import {
  type DuckExport,
  type InstalledSkill,
  type InstallReport,
  type MarketEntry,
  type MarketInspection,
  MarketQuerySchema,
  MarketTargetSchema,
} from "./market"
import { MessagePartSchema, type MessageRef, MessageRefSchema } from "./message"
import {
  type ChangeRecord,
  type PathChoice,
  type Room,
  type TurnOutcome,
  TurnOutcomeSchema,
  type WatchTree,
} from "./room"
import { type SaveRunReply, SaveRunSchema, type SaveTargetsReply } from "./save"
import type {
  FoundProvider,
  ProviderCatalog,
  ProviderVersion,
  RegistryEntry,
} from "./provider"
import { type Settings, SettingsWriteSchema } from "./settings"
import {
  type Surface,
  type SurfaceActionOutcome,
  SurfaceActionSchema,
  SurfaceCommentSchema,
  type SurfaceReadReply,
  SurfaceRendererSchema,
} from "./surface"
import { type PluginViewRef, PluginViewRefSchema } from "./view"
import type { TurnStep } from "./engine"
import type { ReactionRecord, ReplayResult, ResolvedPrompt } from "./workshop"
import type { FileReadReply, FileWriteReply } from "./workspace"

/**
 * Where the socket listens, relative to the port the OS handed out (§11). The
 * core serves the app and this socket from that port, so a client opens
 * `ws://127.0.0.1:<port>/ws`.
 */
export const WIRE_SOCKET_PATH = "/ws"

/**
 * The query parameter carrying the session token (§11). The core prints the app
 * URL with the token already in it, the browser reads it from its own location,
 * and the client sends it back in the `auth` frame.
 */
export const WIRE_TOKEN_PARAM = "token"

/**
 * The query parameter carrying the pages listener's address (§6, §11). Published
 * pages live on a loopback port of their own, apart from the app's, and each is
 * served on an origin of its own — a hostname label on this address's port
 * (`pages.ts`). The launch URL hands the client that address, because the client
 * is what frames them.
 */
export const PAGES_ORIGIN_PARAM = "pages"

/**
 * The prefix of the one line the core prints when it is ready (§1). The line is
 * `<prefix><url>`; the desktop shell reads it from the core's output and sends the
 * window there, so the shell's copy is held to this one by a test.
 */
export const WIRE_LAUNCH_PREFIX = "ducc: "

/**
 * The close codes the core uses when it ends a socket itself (§11). A policy
 * violation is a refusal: the client must not answer it with a retry, because the
 * same handshake would be refused the same way. A protocol error is a frame the
 * core could neither serve nor answer, which a retry may well get past. A
 * going-away is the core closing its doors, which a later attempt may find open
 * again.
 */
export const WIRE_CLOSE_POLICY_VIOLATION = 1008
export const WIRE_CLOSE_PROTOCOL_ERROR = 1002
export const WIRE_CLOSE_GOING_AWAY = 1001

/**
 * What a browser's link to the core reports, and the rail's one light shows (§11).
 * `refused` is the core rejecting this client: the link stops for good, because the
 * same handshake would be refused the same way.
 */
export type ConnectionState = "connecting" | "live" | "offline" | "refused"

/**
 * Where a plugin's own files are served: `${PLUGIN_FILE_PATH}/<pluginId>/<path>`
 * (§2, §6). A view module's path is the manifest's `view`, resolved against the
 * plugin's folder.
 */
export const PLUGIN_FILE_PATH = "/plugin"

/**
 * A command's name; the client sends one of these, the core answers (§11).
 *
 * There is no `room.list` or `duck.list`: the snapshot ships every document
 * envelope, rooms and `duck-spec`s included, and a later write to either
 * arrives as a patch, so a list command would be a second source of truth.
 * `duck.save` covers create as well as update — the first save of a spec id is
 * its creation — and with `duck.memory.set` it is the whole of the duck sheet's
 * writes: the spec and the memories, each one document.
 */
export const COMMAND_NAMES = [
  "auth",
  "room.create",
  "room.open",
  "room.read",
  "room.clear",
  "room.roster.add",
  "room.roster.remove",
  "message.post",
  "surface.action",
  "surface.comment",
  "surface.read",
  "surface.versions",
  "files.complete",
  "files.pick",
  "file.read",
  "file.write",
  "watch.get",
  "watch.set",
  "duck.save",
  "duck.versions",
  "duck.rollback",
  "duck.memory.set",
  "duck.export",
  "duck.import",
  "skill.create",
  "skill.list",
  "market.list",
  "market.inspect",
  "market.install",
  "market.uninstall",
  "market.update",
  "prompt.resolve",
  "replay.list",
  "replay.run",
  "reactions.list",
  "message.steps",
  "routine.run",
  "settings.get",
  "settings.set",
  "providers.list",
  "providers.scan",
  "providers.registry.search",
  "providers.registry.install",
  "providers.registry.remove",
  "providers.restart",
  "providers.checkUpdate",
  "save.targets",
  "save.run",
] as const
export const CommandNameSchema = z.enum(COMMAND_NAMES)
export type CommandName = z.infer<typeof CommandNameSchema>

/**
 * The commands no plugin answers (§11): the core's own, whose reply is a
 * document, a surface or a turn it already holds. Every other command belongs to
 * the plugin whose registrations write it — `market.*`, `skill.*` and a duck's
 * export and import to the market plugin, `save.*` to the save plugin, the watch
 * and search commands to the watcher — and a plugin registers only those (§2).
 */
export const CORE_COMMAND_NAMES = [
  "auth",
  "room.create",
  "room.open",
  "room.read",
  "room.clear",
  "room.roster.add",
  "room.roster.remove",
  "message.post",
  "surface.action",
  "surface.comment",
  "surface.read",
  "surface.versions",
  "file.read",
  "file.write",
  "duck.save",
  "duck.versions",
  "duck.rollback",
  "duck.memory.set",
  "prompt.resolve",
  "replay.list",
  "replay.run",
  "reactions.list",
  "message.steps",
  "routine.run",
  "settings.get",
  "settings.set",
  "providers.list",
  "providers.scan",
  "providers.registry.search",
  "providers.registry.install",
  "providers.registry.remove",
  "providers.restart",
  "providers.checkUpdate",
] as const
export const CoreCommandNameSchema = z.enum(CORE_COMMAND_NAMES)
export type CoreCommandName = z.infer<typeof CoreCommandNameSchema>

/** A command a plugin answers, and the only kind its `commands.register` takes (§11). */
export type PluginCommandName = Exclude<CommandName, CoreCommandName>

/** What each command carries. */
export interface CommandPayloads {
  auth: { token: string }
  "room.create": { name: string; duckIds?: string[] }
  /** Opens the room's tab and answers with the snapshot event (§11). */
  "room.open": { roomId: string }
  /** Marks the room read to now (§1, §4). */
  "room.read": { roomId: string }
  /** Empties the channel's chat and starts every duck's conversation in it over (§4, §5). */
  "room.clear": { roomId: string }
  "room.roster.add": { roomId: string; duckId: string }
  "room.roster.remove": { roomId: string; duckId: string }
  /**
   * Posts one message. `threadRoot` threads it under an earlier message, and
   * `refs` carries both what it points at and whom it mentions: a duck is
   * `{ kind: "duck" }`, a file `{ kind: "file" }`, a surface
   * `{ kind: "surface" }` (§6).
   */
  "message.post": { roomId: string; text: string; threadRoot?: string; refs?: MessageRef[] }
  "surface.action": z.infer<typeof SurfaceActionSchema>
  "surface.comment": z.infer<typeof SurfaceCommentSchema>
  /**
   * Answers what one surface version holds, so a canvas module draws it without
   * a document scan: the version, the source and the element ids (§6, §11).
   */
  "surface.read": { surfaceId: string; version?: number }
  /** The published versions of one surface, so the client offers its history (§6). */
  "surface.versions": { surfaceId: string }
  "files.complete": { prefix: string }
  /** Opens the machine's own file dialog; the core forwards and adds nothing (§7, §11). */
  "files.pick": { roomId: string }
  /** The interface's editor reads one file by its full path; only a watched file opens (§10). */
  "file.read": { path: string }
  /** The editor writes one file whole, and only where the room watches (§10). */
  "file.write": { path: string; text: string }
  "watch.get": { roomId: string }
  "watch.set": { roomId: string; paths: string[] }
  /** Writes a duck's spec; a spec id the registry has not seen is created (§3, §8). */
  "duck.save": { duckId: string; spec: z.infer<typeof DuckSpecSchema> }
  "duck.versions": { duckId: string }
  "duck.rollback": { duckId: string; version: number }
  /** Writes a duck's memories; the `duck-memory` document arrives as a patch (§3, §8). */
  "duck.memory.set": { duckId: string; entries: z.infer<typeof MemoryEntrySchema>[] }
  /** The spec as a marketplace-ready entry, so a duck leaves the app in the shape a catalog reads (§9). */
  "duck.export": { duckId: string }
  /** Installs a duck from a catalog row or a link; the new `duck-spec` arrives as a patch (§9). */
  "duck.import": z.infer<typeof MarketTargetSchema>
  /** Writes a skill made in the app: a folder whose only file is `SKILL.md` (§7, §9). */
  "skill.create": { name: string; description: string }
  "skill.list": Record<string, never>
  "market.list": z.infer<typeof MarketQuerySchema>
  /** What a link or a row would install, read from the fetched source (§9). */
  "market.inspect": z.infer<typeof MarketTargetSchema>
  "market.install": z.infer<typeof MarketTargetSchema>
  "market.uninstall": { entryId: string }
  "market.update": { entryId: string }
  /** What the core assembles for one duck, so a prompt is edited against what it really says (§8). */
  "prompt.resolve": { duckId: string; roomId?: string }
  /** The changes one room recorded, so the workshop replays a real one (§8). */
  "replay.list": { roomId: string }
  /** Runs one change in a scratch conversation; it posts nothing (§8). */
  "replay.run": { duckId: string; changeId: string; spec?: z.infer<typeof DuckSpecSchema> }
  "reactions.list": { roomId: string; eventId?: string }
  /** What the duck thought and which tools it called to write one message (§5, §8). */
  "message.steps": { roomId: string; messageId: string }
  /** Runs one routine by hand, exactly as its trigger would (§3). */
  "routine.run": { duckId: string; routineId: string }
  "settings.get": Record<string, never>
  /** Writes the sheet whole, and a key beside it, never in it (§11). */
  "settings.set": z.infer<typeof SettingsWriteSchema>
  /** Every provider the sources offer now, with its models and status (§3, §11). */
  "providers.list": Record<string, never>
  /** What the sources find installed on this computer (§3, §11). */
  "providers.scan": Record<string, never>
  "providers.registry.search": { query: string }
  /** The registry row names the source that answered it, so the install goes back to that source (§3). */
  "providers.registry.install": { source: string; entryId: string }
  "providers.registry.remove": { source: string; entryId: string }
  /** Restarts one provider's runtime, or every source's when none is named (§3, §11). */
  "providers.restart": { providerId?: string }
  "providers.checkUpdate": { providerId: string }
  "save.targets": Record<string, never>
  /** Writes one message or surface version through a target (§10). */
  "save.run": z.infer<typeof SaveRunSchema>
}

export const COMMAND_PAYLOAD_SCHEMAS: { [K in CommandName]: z.ZodType<CommandPayloads[K]> } = {
  auth: z.object({ token: z.string().min(1) }),
  "room.create": z.object({
    name: z.string().min(1),
    duckIds: z.array(z.string().min(1)).optional(),
  }),
  "room.open": z.object({ roomId: z.string().min(1) }),
  "room.read": z.object({ roomId: z.string().min(1) }),
  "room.clear": z.object({ roomId: z.string().min(1) }),
  "room.roster.add": z.object({ roomId: z.string().min(1), duckId: z.string().min(1) }),
  "room.roster.remove": z.object({ roomId: z.string().min(1), duckId: z.string().min(1) }),
  "message.post": z.object({
    roomId: z.string().min(1),
    text: z.string(),
    threadRoot: z.string().min(1).optional(),
    refs: z.array(MessageRefSchema).optional(),
  }),
  "surface.action": SurfaceActionSchema,
  "surface.comment": SurfaceCommentSchema,
  "surface.read": z.object({
    surfaceId: z.string().min(1),
    version: z.number().int().nonnegative().optional(),
  }),
  "surface.versions": z.object({ surfaceId: z.string().min(1) }),
  "files.complete": z.object({ prefix: z.string() }),
  "files.pick": z.object({ roomId: z.string().min(1) }),
  "file.read": z.object({ path: z.string().min(1) }),
  "file.write": z.object({ path: z.string().min(1), text: z.string() }),
  "watch.get": z.object({ roomId: z.string().min(1) }),
  "watch.set": z.object({ roomId: z.string().min(1), paths: z.array(z.string().min(1)) }),
  "duck.save": z.object({ duckId: z.string().min(1), spec: DuckSpecSchema }),
  "duck.versions": z.object({ duckId: z.string().min(1) }),
  "duck.rollback": z.object({ duckId: z.string().min(1), version: z.number().int().positive() }),
  "duck.memory.set": z.object({ duckId: z.string().min(1), entries: z.array(MemoryEntrySchema) }),
  "duck.export": z.object({ duckId: z.string().min(1) }),
  "duck.import": MarketTargetSchema,
  "skill.create": z.object({ name: z.string().min(1), description: z.string() }),
  "skill.list": z.object({}),
  "market.list": MarketQuerySchema,
  "market.inspect": MarketTargetSchema,
  "market.install": MarketTargetSchema,
  "market.uninstall": z.object({ entryId: z.string().min(1) }),
  "market.update": z.object({ entryId: z.string().min(1) }),
  "prompt.resolve": z.object({
    duckId: z.string().min(1),
    roomId: z.string().min(1).optional(),
  }),
  "replay.list": z.object({ roomId: z.string().min(1) }),
  "replay.run": z.object({
    duckId: z.string().min(1),
    changeId: z.string().min(1),
    spec: DuckSpecSchema.optional(),
  }),
  "reactions.list": z.object({
    roomId: z.string().min(1),
    eventId: z.string().min(1).optional(),
  }),
  "message.steps": z.object({ roomId: z.string().min(1), messageId: z.string().min(1) }),
  "routine.run": z.object({ duckId: z.string().min(1), routineId: z.string().min(1) }),
  "settings.get": z.object({}),
  "settings.set": SettingsWriteSchema,
  "providers.list": z.object({}),
  "providers.scan": z.object({}),
  "providers.registry.search": z.object({ query: z.string() }),
  "providers.registry.install": z.object({ source: z.string().min(1), entryId: z.string().min(1) }),
  "providers.registry.remove": z.object({ source: z.string().min(1), entryId: z.string().min(1) }),
  "providers.restart": z.object({ providerId: z.string().min(1).optional() }),
  "providers.checkUpdate": z.object({ providerId: z.string().min(1) }),
  "save.targets": z.object({}),
  "save.run": SaveRunSchema,
}

/**
 * What each command answers, once it lands (§11). A `null` claim is honest: the
 * committed state arrives as a patch, and `room.open` answers with the snapshot
 * event, so no payload is invented for either.
 */
export interface CommandReplies {
  /** The socket's first frame; its answer is the snapshot event (§11). */
  auth: null
  "room.create": Room
  /** Opening a room answers with the snapshot event, not a reply payload (§11). */
  "room.open": null
  "room.read": null
  "room.clear": null
  "room.roster.add": Room
  "room.roster.remove": Room
  "message.post": null
  /** An element action answers with what it produced: handled, answered, waking or unhandled (§6). */
  "surface.action": SurfaceActionOutcome
  "surface.comment": null
  "surface.read": SurfaceReadReply
  "surface.versions": { versions: Surface[] }
  "files.complete": { choices: PathChoice[] }
  "files.pick": { paths: string[] }
  "file.read": FileReadReply
  "file.write": FileWriteReply
  "watch.get": WatchTree
  "watch.set": null
  "duck.save": null
  "duck.versions": { versions: number[] }
  "duck.rollback": z.infer<typeof DuckSpecSchema>
  "duck.memory.set": null
  "duck.export": DuckExport
  /** The new duck's id; its `duck-spec` arrives as a patch (§9). */
  "duck.import": { duckId: string }
  "skill.create": InstalledSkill
  "skill.list": { skills: InstalledSkill[] }
  "market.list": { entries: MarketEntry[] }
  "market.inspect": MarketInspection
  "market.install": InstallReport
  "market.uninstall": null
  "market.update": InstallReport
  "prompt.resolve": ResolvedPrompt
  "replay.list": { changes: ChangeRecord[] }
  "replay.run": ReplayResult
  "reactions.list": { records: ReactionRecord[] }
  "message.steps": { steps: TurnStep[] }
  "routine.run": null
  "settings.get": Settings
  "settings.set": null
  "providers.list": ProviderCatalog
  "providers.scan": { providers: FoundProvider[] }
  "providers.registry.search": { entries: RegistryEntry[] }
  /** An install adds the provider its entry carries; the page lists again to see it (§3). */
  "providers.registry.install": null
  "providers.registry.remove": null
  "providers.restart": null
  "providers.checkUpdate": ProviderVersion
  "save.targets": SaveTargetsReply
  "save.run": SaveRunReply
}

/** A command frame: every command carries the `id` its reply answers (§11). */
export type WireCommand = {
  [K in CommandName]: { v: typeof WIRE_VERSION; type: K; id: string; payload: CommandPayloads[K] }
}[CommandName]

/** An event's name; the core pushes one of these (§11). */
export const EVENT_NAMES = ["snapshot", "patch", "progress", "turn"] as const
export const EventNameSchema = z.enum(EVENT_NAMES)
export type EventName = z.infer<typeof EventNameSchema>

/**
 * One capability the host registered, as a duck's sheet lists it (§3, §6, §11):
 * the line it shows and the schema its config form is built from, so the app
 * hardcodes no capability of its own.
 */
export const RegisteredCapabilitySchema = z.object({
  id: z.string().min(1),
  description: z.string(),
  /** The config form's JSON Schema, converted from the capability's own (§3). */
  configSchema: z.record(z.string(), z.unknown()),
  /** The tab types a duck holding it may own (§6). */
  tabTypes: z.array(z.string().min(1)),
})
export type RegisteredCapability = z.infer<typeof RegisteredCapabilitySchema>

/**
 * One tab type the host registered, by id, so the client can offer a new tab of it (§6, §11).
 */
export const RegisteredTabTypeSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  renderer: SurfaceRendererSchema.optional(),
  channel: z.boolean().optional(),
})
export type RegisteredTabType = z.infer<typeof RegisteredTabTypeSchema>

/** What each event carries: a full snapshot, a document patch, a live part, or a turn's edges (§11). */
export interface EventPayloads {
  snapshot: {
    documents: z.infer<typeof DocumentEnvelopeSchema>[]
    /** The plugins whose views the client may import, and the tab types each draws (§2, §6). */
    views: PluginViewRef[]
    /** The capabilities a duck's sheet lists, so the app hardcodes none of them (§3). */
    capabilities: RegisteredCapability[]
    /** The tab types the host registered, by id (§6). */
    tabTypes: RegisteredTabType[]
    /** The renderers the host registered, by id (§6). */
    renderers: string[]
    /**
     * The home folder, so the client shows a path as `~/…` without asking the
     * page where it runs (§7, §11).
     */
    home: string
    /**
     * The person's own folder of definition files, in the config folder (§9, §11): the settings
     * page names it, so a person knows where a file goes without being told a path by hand.
     */
    definitionFolder?: string
  }
  patch: { changes: z.infer<typeof DocumentEnvelopeSchema>[] }
  /**
   * One part of a turn still running (§5, §6). `turnId` groups the parts of one
   * turn, and `slot` is the placeholder's key: the index the part takes in the
   * message the turn posts, so the client replaces the placeholder in place
   * instead of appending beside it. `replay` marks the parts of a workshop
   * replay, which never land in the room (§8).
   */
  progress: {
    roomId: string
    duckId: string
    turnId: string
    slot: number
    part: z.infer<typeof MessagePartSchema>
    replay?: boolean
  }
  /**
   * A turn's two edges (§2, §4, §5): `started` the moment the core admits it,
   * so the window shows the duck working before its first part arrives, and
   * `settled` with how it ended, so the placeholder stops waiting.
   */
  turn: {
    roomId: string
    duckId: string
    turnId: string
    state: "started" | "settled"
    outcome?: TurnOutcome
  }
}

export const EVENT_PAYLOAD_SCHEMAS: { [K in EventName]: z.ZodType<EventPayloads[K]> } = {
  snapshot: z.object({
    documents: z.array(DocumentEnvelopeSchema),
    views: z.array(PluginViewRefSchema),
    capabilities: z.array(RegisteredCapabilitySchema),
    tabTypes: z.array(RegisteredTabTypeSchema),
    renderers: z.array(z.string().min(1)),
    home: z.string().min(1),
    definitionFolder: z.string().min(1).optional(),
  }),
  patch: z.object({ changes: z.array(DocumentEnvelopeSchema) }),
  progress: z.object({
    roomId: z.string().min(1),
    duckId: z.string().min(1),
    turnId: z.string().min(1),
    slot: z.number().int().nonnegative(),
    part: MessagePartSchema,
    replay: z.boolean().optional(),
  }),
  turn: z.object({
    roomId: z.string().min(1),
    duckId: z.string().min(1),
    turnId: z.string().min(1),
    state: z.enum(["started", "settled"]),
    outcome: TurnOutcomeSchema.optional(),
  }),
}

/** A frame from the core. */
export type WireEvent = {
  [K in EventName]: { v: typeof WIRE_VERSION; type: K; id?: string; payload: EventPayloads[K] }
}[EventName]

/** Why a command failed; the client shows the message and keys off the code (§11). */
export interface ReplyError {
  code: string
  message: string
}

export const ReplyErrorSchema: z.ZodType<ReplyError> = z.object({
  code: z.string().min(1),
  message: z.string(),
})

/** The frame type that answers one command by its `id` (§11). */
export const REPLY_TYPE = "reply"

/** The frame the core sends for one command, its payload typed by that command (§11). */
export type CommandReply<K extends CommandName> = {
  v: typeof WIRE_VERSION
  type: typeof REPLY_TYPE
  id: string
} & ({ ok: true; payload: CommandReplies[K] } | { ok: false; error: ReplyError })

/** A reply as it travels; `ok: false` carries why instead of a payload (§11). */
export const ReplyFrameSchema = z.discriminatedUnion("ok", [
  z.object({
    v: z.literal(WIRE_VERSION),
    type: z.literal(REPLY_TYPE),
    id: z.string().min(1),
    ok: z.literal(true),
    payload: z.unknown(),
  }),
  z.object({
    v: z.literal(WIRE_VERSION),
    type: z.literal(REPLY_TYPE),
    id: z.string().min(1),
    ok: z.literal(false),
    error: ReplyErrorSchema,
  }),
])
export type ReplyFrame = z.infer<typeof ReplyFrameSchema>

/**
 * A command or event frame as it travels; a reply frame is `ReplyFrameSchema` (§11). The
 * name is any string here, because each side must be able to read a frame naming something
 * it does not know — to answer it, or to say it cannot — rather than drop the socket. Which
 * names exist, and what each carries, is the `COMMAND_PAYLOAD_SCHEMAS`/`EVENT_PAYLOAD_SCHEMAS`
 * question those maps answer.
 */
export const WireFrameSchema = z.object({
  v: z.literal(WIRE_VERSION),
  type: z.string().min(1),
  id: z.string().min(1).optional(),
  payload: z.unknown(),
})
export type WireFrame = z.infer<typeof WireFrameSchema>

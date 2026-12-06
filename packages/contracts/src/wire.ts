import { z } from "zod"
import { DocumentEnvelopeSchema } from "./documents"
import { DuckSpecSchema, MemoryEntrySchema } from "./duck"
import { WIRE_VERSION } from "./limits"
import { type InstallReport, MarketEntryKindSchema } from "./market"
import { MessagePartSchema, type MessageRef, MessageRefSchema } from "./message"
import {
  type FileMatch,
  type Room,
  type TurnOutcome,
  TurnOutcomeSchema,
  type WatchList,
} from "./room"
import { type SurfaceActionOutcome, SurfaceActionSchema, SurfaceCommentSchema } from "./surface"
import { type PluginViewRef, PluginViewRefSchema } from "./view"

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
 * Where a plugin's own files are served: `${PLUGIN_FILE_PATH}/<pluginId>/<path>`
 * (§2, §6). A view module's path is the manifest's `view`, resolved against the
 * plugin's folder.
 */
export const PLUGIN_FILE_PATH = "/plugin"

/**
 * Where one published page version is served, and framed:
 * `${SURFACE_PAGE_PATH}/<roomId>/<surfaceId>/<version>` (§6).
 */
export const SURFACE_PAGE_PATH = "/page"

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
  "room.roster.add",
  "room.roster.remove",
  "message.post",
  "surface.action",
  "surface.comment",
  "files.search",
  "watch.get",
  "watch.set",
  "duck.save",
  "duck.versions",
  "duck.rollback",
  "duck.memory.set",
  "install",
] as const
export const CommandNameSchema = z.enum(COMMAND_NAMES)
export type CommandName = z.infer<typeof CommandNameSchema>

/** What each command carries. */
export interface CommandPayloads {
  auth: { token: string }
  "room.create": { name: string; duckIds?: string[] }
  /** Opens the room's tab and answers with the snapshot event (§11). */
  "room.open": { roomId: string }
  /** Marks the room read to now (§1, §4). */
  "room.read": { roomId: string }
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
  "files.search": { roomId: string; query: string }
  "watch.get": { roomId: string }
  "watch.set": { roomId: string; paths: string[] }
  /** Writes a duck's spec; a spec id the registry has not seen is created (§3, §8). */
  "duck.save": { duckId: string; spec: z.infer<typeof DuckSpecSchema> }
  "duck.versions": { duckId: string }
  "duck.rollback": { duckId: string; version: number }
  /** Writes a duck's memories; the `duck-memory` document arrives as a patch (§3, §8). */
  "duck.memory.set": { duckId: string; entries: z.infer<typeof MemoryEntrySchema>[] }
  install: { source: string; kind: z.infer<typeof MarketEntryKindSchema> }
}

export const COMMAND_PAYLOAD_SCHEMAS: { [K in CommandName]: z.ZodType<CommandPayloads[K]> } = {
  auth: z.object({ token: z.string().min(1) }),
  "room.create": z.object({
    name: z.string().min(1),
    duckIds: z.array(z.string().min(1)).optional(),
  }),
  "room.open": z.object({ roomId: z.string().min(1) }),
  "room.read": z.object({ roomId: z.string().min(1) }),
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
  "files.search": z.object({ roomId: z.string().min(1), query: z.string() }),
  "watch.get": z.object({ roomId: z.string().min(1) }),
  "watch.set": z.object({ roomId: z.string().min(1), paths: z.array(z.string().min(1)) }),
  "duck.save": z.object({ duckId: z.string().min(1), spec: DuckSpecSchema }),
  "duck.versions": z.object({ duckId: z.string().min(1) }),
  "duck.rollback": z.object({ duckId: z.string().min(1), version: z.number().int().positive() }),
  "duck.memory.set": z.object({ duckId: z.string().min(1), entries: z.array(MemoryEntrySchema) }),
  install: z.object({ source: z.string().min(1), kind: MarketEntryKindSchema }),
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
  "room.roster.add": Room
  "room.roster.remove": Room
  "message.post": null
  /** An element action answers with what it produced: handled, answered, waking or unhandled (§6). */
  "surface.action": SurfaceActionOutcome
  "surface.comment": null
  "files.search": { matches: FileMatch[] }
  "watch.get": WatchList
  "watch.set": null
  "duck.save": null
  "duck.versions": { versions: number[] }
  "duck.rollback": z.infer<typeof DuckSpecSchema>
  "duck.memory.set": null
  install: InstallReport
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
 * The project the core runs on, so the header can name it before any document
 * arrives (§11, §12): its folder's name and the root every path resolves
 * against.
 */
export const ProjectSchema = z.object({
  name: z.string().min(1),
  root: z.string().min(1),
})
export type Project = z.infer<typeof ProjectSchema>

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

/** One tab type the host registered, by id, so the client can offer a new tab of it (§6, §11). */
export const RegisteredTabTypeSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  /** The renderer that draws it, when it draws a surface. */
  renderer: z.string().min(1).optional(),
})
export type RegisteredTabType = z.infer<typeof RegisteredTabTypeSchema>

/** What each event carries: a full snapshot, a document patch, a live part, or a turn's edges (§11). */
export interface EventPayloads {
  snapshot: {
    project: Project
    documents: z.infer<typeof DocumentEnvelopeSchema>[]
    /** The plugins whose views the client may import, and the tab types each draws (§2, §6). */
    views: PluginViewRef[]
    /** The capabilities a duck's sheet lists, so the app hardcodes none of them (§3). */
    capabilities: RegisteredCapability[]
    /** The tab types the host registered, by id (§6). */
    tabTypes: RegisteredTabType[]
    /** The renderers the host registered, by id (§6). */
    renderers: string[]
  }
  patch: { changes: z.infer<typeof DocumentEnvelopeSchema>[] }
  /**
   * One part of a turn still running (§5, §6). `turnId` groups the parts of one
   * turn, and `slot` is the placeholder's key: the index the part takes in the
   * message the turn posts, so the client replaces the placeholder in place
   * instead of appending beside it.
   */
  progress: {
    roomId: string
    duckId: string
    turnId: string
    slot: number
    part: z.infer<typeof MessagePartSchema>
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
    project: ProjectSchema,
    documents: z.array(DocumentEnvelopeSchema),
    views: z.array(PluginViewRefSchema),
    capabilities: z.array(RegisteredCapabilitySchema),
    tabTypes: z.array(RegisteredTabTypeSchema),
    renderers: z.array(z.string().min(1)),
  }),
  patch: z.object({ changes: z.array(DocumentEnvelopeSchema) }),
  progress: z.object({
    roomId: z.string().min(1),
    duckId: z.string().min(1),
    turnId: z.string().min(1),
    slot: z.number().int().nonnegative(),
    part: MessagePartSchema,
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

/** A command or event frame as it travels; a reply frame is `ReplyFrameSchema` (§11). */
export const WireFrameSchema = z.object({
  v: z.literal(WIRE_VERSION),
  type: z.union([CommandNameSchema, EventNameSchema]),
  id: z.string().min(1).optional(),
  payload: z.unknown(),
})
export type WireFrame = z.infer<typeof WireFrameSchema>

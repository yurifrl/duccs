import { z } from "zod"
import { CapabilityContributionsSchema } from "./duck"
import { DocumentEnvelopeSchema, DocumentRetireSchema } from "./documents"
import { WIRE_VERSION } from "./limits"
import { MessagePartSchema } from "./message"
import { type CommandName, type CommandPayloads, type CommandReplies, type SessionFeatures, SessionFeaturesSchema } from "./operation"
import { type TurnOutcome, TurnOutcomeSchema } from "./room"
import { SurfaceRendererSchema } from "./surface"
import { PluginViewRefSchema } from "./view"

export * from "./operation"

/**
 * Where the socket listens, relative to the port the OS handed out (§11). The
 * core serves the app and this socket from that port, so a client opens
 * `ws://127.0.0.1:<port>/ws`.
 */
export const WIRE_SOCKET_PATH = "/ws"

/** CLI and server exchange workspace credentials only over TLS or loopback.
 * A configured address is an origin. Never accept embedded credentials or a path. */
export function deploymentOrigin(value: string): URL | undefined {
  const url = URL.parse(value)
  if (!url || url.href !== url.origin + "/") return
  if (url.protocol === "https:") return url
  if (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return url
}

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
export const RegisteredCapabilitySchema = CapabilityContributionsSchema.extend({
  pluginId: z.string().min(1).optional(),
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

/** The host replaces this header in one patch when a plugin loads or retires. */
export const RegistrationHeaderSchema = z.object({
  generation: z.number().int().nonnegative().optional(),
  views: z.array(PluginViewRefSchema),
  capabilities: z.array(RegisteredCapabilitySchema),
  tabTypes: z.array(RegisteredTabTypeSchema),
  renderers: z.array(z.string().min(1)),
})
export type RegistrationHeader = z.infer<typeof RegistrationHeaderSchema>

/** Older hosts are local. Production exposes no home folder. */
export const StorageModeSchema = z.enum(["local", "production"])
export type StorageMode = z.infer<typeof StorageModeSchema>

/** What each event carries: a full snapshot, a document patch, a live part, or a turn's edges (§11). */
export interface EventPayloads {
  snapshot: RegistrationHeader & SessionFeatures & {
    roomId?: string
    documents: z.infer<typeof DocumentEnvelopeSchema>[]
    storageMode?: StorageMode
    /** Whether this core can keep pictures. An older host sends nothing, which reads as no. */
    pictures?: boolean
    /**
     * The home folder, so the client shows a path as `~/…` without asking the
     * page where it runs (§7, §11).
     */
    home?: string
    /**
     * The person's own folder of definition files, in the config folder (§9, §11): the settings
     * page names it, so a person knows where a file goes without being told a path by hand.
     */
    definitionFolder?: string
  }
  patch: { changes: z.infer<typeof DocumentEnvelopeSchema>[]; retires?: z.infer<typeof DocumentRetireSchema>[]; registrations?: RegistrationHeader }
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
  snapshot: RegistrationHeaderSchema.extend({
    roomId: z.string().optional(),
    ...SessionFeaturesSchema.shape,
    documents: z.array(DocumentEnvelopeSchema),
    storageMode: StorageModeSchema.optional(),
    pictures: z.boolean().optional(),
    home: z.string().min(1).optional(),
    definitionFolder: z.string().min(1).optional(),
  }),
  patch: z.object({ changes: z.array(DocumentEnvelopeSchema), retires: z.array(DocumentRetireSchema).optional(), registrations: RegistrationHeaderSchema.optional() }),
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

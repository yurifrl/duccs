import type { DefineOperation } from "./operation"
import type { z } from "zod"

import type { MessagePart } from "./catalog"
import type { DeliveryStatus } from "./message"
import type { ProtectedTurn } from "./message-context"
import type { DocumentWrite } from "./documents"
import type { DuckInput, DuckSpec, ModelRef } from "./duck"
import type { DeliveryDecision } from "./delivery"
import type { ConversationEntry } from "./engine"
import type { InstalledPlugin, InstalledSkill, MarketEntry, MarketSource } from "./market"
import type { SaveRun, SaveRunReply, SaveTargetInfo } from "./save"
import type { CanvasTab, StoredSurface, Surface, SurfaceInput, SurfaceWriteInput } from "./surface"
import type { WaitKey } from "./tools"
import type { CommandPayloads, CommandReplies, PluginCommandName } from "./wire"

/**
 * The core's services a plugin cannot build for itself (§2, §4, §5): the watch
 * tables behind the watcher, the roster and the chain rules behind `ask_duck`,
 * and the admission of a turn behind a driver. A plugin reaches these through
 * `CoreServices`; none of them hands a plugin the database, the router or the
 * engine's transaction.
 */

export type LogLevel = "debug" | "info" | "warn" | "error"

/** One line a logger wrote; `data` carries whatever the caller attaches (§11). */
export interface LogEntry {
  level: LogLevel
  scope: string
  message: string
  at: number
  data?: Record<string, unknown>
}

/**
 * The log a plugin writes to (§2, §11): the core's own log, with the scope already set to the
 * plugin's id, so every entry a plugin writes is read back as that plugin's. The ring the core
 * keeps, and where each entry also goes, stay the core's business; a plugin only writes lines.
 */
export interface LogPort {
  debug(message: string, data?: Record<string, unknown>): void
  info(message: string, data?: Record<string, unknown>): void
  warn(message: string, data?: Record<string, unknown>): void
  error(message: string, data?: Record<string, unknown>): void
}

/** One duck call a tool asks the core to run (§5). */
export interface HandOffRequest {
  roomId: string
  /** The caller's conversation: the turn whose event is handed off. */
  conversationId: string
  duckIds: readonly string[]
}

/** The ducks that got the event, or the one line that says why none did. */
export type HandOffOutcome = { kind: "handed"; duckIds: string[] } | { kind: "refused"; reason: string }

/** A provider's key, for a plugin that calls that provider itself (§11). */
export interface KeyPort {
  /** The key saved for one provider; nothing when none is saved or the store cannot answer. */
  get(providerId: string): Promise<string | undefined>
}

export interface DuckCallRequest {
  roomId: string
  /** The caller's conversation, which the answer is signalled back to. */
  conversationId: string
  /** The duck asked. */
  duckId: string
  question: string
  /** The key the caller's own call parks on, which the core answers with the output (§5). */
  wait: WaitKey
}

/** What the core started: the call's own conversation, and the duck the room names. */
export interface DuckCallStarted {
  kind: "started"
  conversationId: string
  name: string
}

/** What the core refused, in the one line the caller reads. */
export interface DuckCallRefused {
  kind: "refused"
  reason: string
}

export type DuckCallOutcome = DuckCallStarted | DuckCallRefused

/** The room's ducks, and calling one (§3, §5). */
export interface DuckPort {
  /** The room's roster in order, each spec parsed; an unreadable spec is skipped (§3). */
  roster(roomId: string): Promise<DuckSpec[]>
  /**
   * Runs one duck call in a conversation of its own and answers the caller's
   * park with the duck's output. Refuses, in one line, a duck already in the
   * chain, a chain deeper than `MAX_DUCK_CALL_DEPTH`, and a duck not installed
   * in the room (§4, §5), so a tool never reads the chain off a conversation id.
   */
  call(request: DuckCallRequest): Promise<DuckCallOutcome>
  /**
   * The channel's own agent hands the event it is answering to ducks of the room, which then answer
   * in the channel. Only that agent's running turn may call it, and a duck handed an event cannot
   * hand it on, so a chain is the person, the agent, a duck (§4).
   */
  handOff(request: HandOffRequest): Promise<HandOffOutcome>
  /**
   * Keeps what a quick check found during the caller's running turn, so the room's record can show
   * why each duck did or did not answer (§8). Nothing is kept when no turn runs there.
   */
  explain(request: { roomId: string; conversationId: string; decision: DeliveryDecision }): Promise<void>
  /** One duck's spec by id; undefined when the project has none (§3). */
  get(id: string): Promise<DuckSpec | undefined>
  /**
   * Commits one duck's spec, creating it when the id is new — what an installed
   * `duck` entry lands as, so the market never writes a second table (§3, §9).
   */
  save(spec: DuckSpec, expectedVersion?: number): Promise<void>
}

/** One live room link. A detach invalidates this binding even on rapid relink. */
export interface WorkspaceBinding {
  readonly signal: AbortSignal
  identify(relativePath: string): Promise<{ absolute: string; fileId: string }>
  verify(): Promise<void>
  release(): void
}

/** Only the winning grants of a current roster member may authorize private reads. */
export interface GrantAccess {
  version: number
  spec: DuckSpec
  model?: ModelRef
  toolSources: Readonly<Record<string, string>>
}

export interface AccessPort {
  bind(roomId: string, workspaceId: string, signal: AbortSignal): Promise<WorkspaceBinding>
  grants(roomId: string, duckId: string): Promise<GrantAccess | undefined>
  /** Roster removals, grant changes and clearing a log revoke existing authorizations. */
  subscribe(listener: (change: { duckId?: string; roomId?: string; members?: readonly string[]; logEpoch?: number }) => void): () => void
}

/** The core's turn machinery: the one way a driver admits a turn (§3 step 5). */
export interface TurnPort {
  /**
   * Submits one turn of a duck and resolves with the entries it wrote once it
   * can run no more — a parked call is idle, not stuck. The core mints the
   * submission id and settles the client's request, and only this turn's entries
   * come back, so a driver keeps no cursor and no ref of its own (§5).
   */
  run(input: DuckInput): Promise<ConversationEntry[]>
  /** One opt-in failure episode. The issuing plugin owns the consent and evidence lifetime. */
  suggest?(input: {
    roomId: string
    duckId: string
    eventId: string
    cause: string
    logEpoch: number
    protectedTurn: ProtectedTurn
  }): Promise<Exclude<DeliveryStatus, "pending">>
}

/**
 * The surface store behind a canvas (§6): versions, drafts and the tabs they
 * are drawn in. A plugin that carries the `canvas` capability reaches it here
 * and never owns a version table of its own.
 */
export interface SurfacePort {
  /** Creates a surface and its first version. */
  create(input: SurfaceInput): Promise<StoredSurface>
  /** Writes version N+1, reusing any bytes that did not change. */
  write(surfaceId: string, input: SurfaceWriteInput): Promise<StoredSurface>
  /**
   * Writes the draft the next version would have, without publishing it (§6 step
   * 2). Progress commits call this at most once a second; the source comes back
   * so the next patch starts from it.
   */
  draft(conversationId: string, surfaceId: string, input: SurfaceWriteInput): Promise<StoredSurface>
  /**
   * The writes that publish every draft one conversation made, as version N+1
   * with its tab marked unseen (§6 step 4). The caller commits them together
   * with the call's result and the part that names it, so a version and its
   * message land in one document write.
   */
  promote(conversationId: string): Promise<DocumentWrite[]>
  /**
   * One version, or the current bytes when `version` is left out: the draft
   * while a call builds, else the newest published version (§6).
   */
  read(surfaceId: string, version?: number): Promise<StoredSurface | undefined>
  /** Every published version of one surface, oldest first. */
  versions(surfaceId: string): Promise<Surface[]>
  /** The surfaces and canvases of one room, newest published version of each. */
  list(roomId: string): Promise<StoredSurface[]>
  /** The room's canvas tabs, with the version each one shows (§6). */
  listTabs(roomId: string): Promise<CanvasTab[]>
}

/**
 * A durable key-value the host scopes to the plugin that asks (§2, §5): the
 * last-fired time a schedule keeps across a cold restart, the pages the docs
 * tool cached. The host prefixes every key with the plugin's id, so two plugins
 * never meet in one namespace, and a value is JSON — parsed on the way out, so a
 * plugin never reads the database.
 */
export interface StatePort {
  /** The value under one key, or `undefined` when nothing was written yet. */
  get<T = unknown>(key: string): Promise<T | undefined>
  /** Writes one JSON value under one key, replacing what was there. */
  set(key: string, value: unknown): Promise<void>
  /** Removes one key; removing a key that is not there does nothing. */
  delete(key: string): Promise<void>
  /**
   * Every entry whose key starts with `prefix`, in key order, so a plugin that
   * keeps a family of keys lists them without a table of its own.
   */
  list<T = unknown>(prefix: string): Promise<{ key: string; value: T }[]>
}

/**
 * The commands no core handler answers (§11). A plugin registers only those:
 * the core keeps its own, and one command is answered by one plugin.
 */
export interface Commands<Release = void> {
  define: DefineOperation<Release>
  /**
   * Claims one command. A name in `CORE_COMMAND_NAMES` is refused, and so is a
   * name another plugin already claimed — a second registration of the same
   * command would be a second source of truth. The handler's payload and reply
   * are the ones the wire contract already declares for that name.
   */
  register<K extends PluginCommandName>(
    name: K,
    handler: (payload: CommandPayloads[K]) => Promise<CommandReplies[K]> | CommandReplies[K],
  ): Release
}

/**
 * The installed skills (§7, §9): the folders behind `/skills/<name>`. A duck
 * reaches one through its mount; the host owns the list and writes the marks a
 * skill carries, so a plugin never reads the skills folder itself.
 */
export interface SkillPort {
  /** Every installed skill, in name order. */
  installed(): Promise<InstalledSkill[]>
  /** The folder one skill occupies, which its mount resolves to. */
  pathOf(name: string): Promise<string | undefined>
  /**
   * Announces that a skill was installed, removed or updated, so the prompt a
   * duck resolves next names the skills that exist now (§7, §9). The mark keeps
   * what it answers to: skills are a document write, and the ducks the change
   * touches wake through the same path a spec's change does.
   */
  changed(name: string): void
}

/**
 * The registered market sources (§9). The plugin that answers `market.*` reads
 * them here and fetches a pasted link through `resolve`, so a link and a catalog
 * row reach one entry shape; nothing in a plugin keeps a source of its own.
 */
export interface MarketPort {
  /** Every registered source, in the order the host loaded them. */
  sources(): MarketSource[]
  /** Fetches the link a person pasted and answers the entry it names (§9). */
  resolve(source: string): Promise<MarketEntry>
  /** Every installed plugin, so an install can say what it would replace (§2, §9). */
  plugins(): Promise<InstalledPlugin[]>
}

/** Where a save target writes, behind `save.*` (§10). */
export interface SavePort {
  /** Every target a plugin registered, as `save.targets` answers it. */
  targets(): SaveTargetInfo[]
  /**
   * Runs one target over one message or one surface version. A target that is
   * not registered is refused in one line; the reply is the path it wrote.
   */
  run(request: SaveRun): Promise<SaveRunReply>
}

/** One tool as a driver with its own agent loop offers it to its model (§3, §5). */
export interface HarnessTool {
  name: string
  description: string
  /** The tool's own argument schema; the core validates a call against it again before it runs. */
  parameters: z.ZodTypeAny
}

/**
 * The fields of a tool's argument object, which is what an agent SDK registers a tool with. Every
 * tool in the app takes an object; one that does not cannot be offered to an agent and is left out.
 */
export function toolFields(offered: HarnessTool): Record<string, z.ZodTypeAny> | undefined {
  const shape = (offered.parameters as { shape?: unknown }).shape
  return typeof shape === "object" && shape !== null ? (shape as Record<string, z.ZodTypeAny>) : undefined
}

/** What one tool call answered: the text the model reads next, and the part the room was shown. */
export interface HarnessAnswer {
  output: string
  part?: MessagePart
  /** Set when the call did not run or its tool failed. */
  failed?: boolean
}

/**
 * One turn of a duck, opened for a driver that runs its own agent loop (§3, §5): the prompt and
 * the tools the core resolved for this duck, and the one way to run a tool. A call goes through the
 * same steps a model duck's does — hooks, validation, the tool, its documents — so a canvas version
 * or a block lands the same way whichever loop asked for it.
 */
export interface HarnessTurn {
  /** The duck's assembled system prompt (§3). */
  system: string
  tools: HarnessTool[]
  /** The model the duck runs, its own or the app default: the driver names it to its agent (§3). */
  model?: ModelRef
  /** The duck's folders, mount path to absolute host folder (§7). */
  mounts: Record<string, string>
  /** Runs one tool call and resolves with its answer; a call that waits on a person resolves when answered. */
  call(request: { callId: string; name: string; args: unknown }): Promise<HarnessAnswer>
  /** Shows a part in the room while the turn still runs; the driver still returns it at the end. */
  say(part: MessagePart): void
}

/**
 * How a plugin's duck driver reaches what the core resolved for a duck (§2, §3). The bundled model
 * driver hands the whole turn to the engine through `TurnPort`; a driver that brings its own agent
 * loop opens the turn here instead and returns the parts it gathered.
 */
export interface HarnessPort {
  open(input: DuckInput): Promise<HarnessTurn>
}

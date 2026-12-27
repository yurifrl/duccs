import { z } from "zod"

import type { OperationResult, PrivateEvent } from "./operation"
import type { ComposerContext } from "./message-context"
import type { ReviewState } from "./review"
import type { ChannelWorkspace, FileReadReply, WorkspaceDirectory } from "./workspace"
import { PluginOriginSchema } from "./plugin"
import type { DuckSpec, ModelRef } from "./duck"
import type { Room, Tab } from "./room"
import type { CommandName, CommandPayloads, CommandReplies, EventName, EventPayloads } from "./wire"

/**
 * What a plugin's view receives in the browser, and nothing else (§2, §6, §11):
 * the room the window shows, the ducks it resolves to, and the wire — the same
 * socket the app's own interface uses. A view holds no database handle and no
 * engine; it asks the core and is answered.
 */
export interface PluginView {
  /** The plugin this view belongs to, as the manifest names it (§2). */
  readonly pluginId: string
  /** The room the window is showing (§1, §6). */
  readonly room: Room
  /**
   * The tab this view draws (§6): the host mounts one module per tab, and a
   * module registered for several tab types reads its own type, title and duck
   * from here rather than guessing which one it was handed.
   */
  readonly tab: Tab
  /** Identifies a specific surface when a duck owns several tabs of the same type. */
  readonly surfaceId?: string
  /** A message names a published version. Draw this exact read without following live patches. */
  readonly inline?: CommandReplies["surface.read"]
  /** The room's roster, resolved so the header can name each duck (§3, §6). */
  readonly ducks: DuckSpec[]
  /**
   * The pages listener's address (§6, §11), from the launch URL, the way the
   * token comes. Left out when the URL names none: a renderer then shows that it
   * cannot draw a page, instead of framing the app's own origin, which no page
   * lives on and which a page must never share.
   */
  readonly pagesOrigin?: string
  /**
   * Sends one command and resolves with its reply payload; the host mints the
   * frame's id. A command the core refuses rejects with a `ReplyError`, so the
   * view shows the same message the app does without reading the frame (§11).
   */
  send<K extends CommandName>(type: K, payload: CommandPayloads[K]): Promise<CommandReplies[K]>
  /**
   * Subscribes to one event and returns the function that unsubscribes. A view
   * receives the pushes the app receives: the snapshot on open, a patch per
   * committed document, a part while a turn still runs (§11).
   */
  subscribe<K extends EventName>(event: K, handler: (payload: EventPayloads[K]) => void): () => void
}

/** A settings editor changes only the draft supplied by the form that owns it. */
export interface SettingsView {
  scope: "grant" | "defaults"
  duckId?: string
  value: unknown
  defaults: unknown
  errors: Readonly<Record<string, string>>
  onChange(value: unknown): void
}

export interface EditorSelection {
  path: string
  workspaceId: string
  fileId: string
  revision: number
  from: number
  to: number
}

export interface EditorBuffer {
  fileId: string
  revision: number
  text: string
  base: string
  dirty: boolean
  conflict: boolean
}

/** A window's actual Files session. Only linked paths can be opened through this port. */
export interface EditorAccess {
  workspaces(): readonly ChannelWorkspace[]
  workspace(id: string): ChannelWorkspace | undefined
  buffer(path: string): EditorBuffer | undefined
  readFile(path: string): Promise<FileReadReply>
  browse(path: string, offset: number): Promise<WorkspaceDirectory>
  selection(): EditorSelection | undefined
  /** Commands that require the mounted editor are absent on headless hosts. */
  cursorLine?(): number | undefined
  complete?(): void
  reveal(selection: EditorSelection): void
  open(path: string, range?: { from: number; to: number }): Promise<void>
  subscribe(onChange: () => void): () => void
}

/** A single plugin instance shared by its panels and the existing editor, scoped to this room and generation. */
export interface WorkspaceView extends Omit<PluginView, "tab" | "surfaceId"> {
  signal: AbortSignal
  editor: EditorAccess
  defaultModel?: ModelRef
  reviews: readonly ReviewState[]
  logEpoch: number
  invoke(id: string, input: unknown, signal?: AbortSignal): Promise<OperationResult>
  onPrivate(handler: (event: PrivateEvent) => void): () => void
  activate(capabilityId: string, panelId: string): void
  compose(context: ComposerContext): void
  openThread(rootId: string): void
  reviewStatus(rootId: string, outdated: boolean): void
  notify(message: string): void
  openCommands?(): void
}

export type ReviewCommand = "resolve" | "reopen" | "reattach" | "reply"

/** Re-evaluate when the workspace changes, and again before dispatching a shortcut. */
export interface WorkspaceCommand {
  title: string
  detail: string
  shortcut?: string
  /** A reason is shown in place of the description when the command is unavailable. */
  disabled?: string
  run(): void
}

export interface WorkspaceController {
  toolbar?: (view: WorkspaceView) => unknown
  status?: (view: WorkspaceView) => unknown
  commands?(): readonly WorkspaceCommand[]
  subscribe?(change: () => void): () => void
  selectProject?(workspaceId: string): void
  ask?(selection: EditorSelection): void
  review?(state: ReviewState, action: ReviewCommand, text?: string): Promise<void>
}

export interface EditorExtensionView<Controller = WorkspaceController | undefined> extends WorkspaceView {
  controller: Controller
  capabilityId: string
}

export interface PanelView<Controller = WorkspaceController | undefined> extends EditorExtensionView<Controller> {
  panelId: string
}

export interface PluginViewModule<Extension = unknown> {
  default?: (view: PluginView) => unknown
  settings?: Record<string, (input: SettingsView) => unknown>
  workspace?: (view: WorkspaceView) => WorkspaceController
  panels?: Record<string, (view: PanelView) => unknown>
  editorExtensions?: Record<string, (input: EditorExtensionView) => readonly Extension[]>
}

/**
 * One plugin whose view the client may import (§2, §6): the host resolves the
 * manifest's `view` against the plugin folder and names the tab types that
 * module draws, so the client can map a tab's `type` to the module it loads.
 */
export const PluginViewRefSchema = z.object({
  pluginId: z.string().min(1),
  generation: z.number().int().nonnegative().optional(),
  release: z.string().min(1).optional(),
  origin: PluginOriginSchema.optional(),
  /** The path `PageServer.file` serves the module at (§6). */
  path: z.string().min(1),
  tabTypes: z.array(z.string().min(1)),
})
export type PluginViewRef = z.infer<typeof PluginViewRefSchema>

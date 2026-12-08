import { z } from "zod"

import type { DuckSpec } from "./duck"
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
  /**
   * The one surface to draw, when the host names it (§6): a surface placed inline in a message. Left
   * out for a tab, where the view draws the surface its tab's duck owns.
   */
  readonly surfaceId?: string
  /** The room's roster, resolved so the header can name each duck (§3, §6). */
  readonly ducks: DuckSpec[]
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

/**
 * A plugin's prebuilt view module, as the client `import()`s it (§2, §6): the
 * default export draws one tab from what `PluginView` hands it. The module is
 * built, not shipped as source, and the manifest's `view` is the path
 * `PageServer.file` serves it at.
 */
export interface PluginViewModule {
  default: (view: PluginView) => unknown
}

/**
 * One plugin whose view the client may import (§2, §6): the host resolves the
 * manifest's `view` against the plugin folder and names the tab types that
 * module draws, so the client can map a tab's `type` to the module it loads.
 */
export const PluginViewRefSchema = z.object({
  pluginId: z.string().min(1),
  /** The path `PageServer.file` serves the module at (§6). */
  path: z.string().min(1),
  tabTypes: z.array(z.string().min(1)),
})
export type PluginViewRef = z.infer<typeof PluginViewRefSchema>

/**
 * The modules a plugin's view leaves unresolved because the app answers them (§2, §6): the app's
 * own React, its component set and the wire contract, so a view draws with one copy of each
 * instead of bundling a second. The client's import map names exactly these, which is why a
 * plugin's manifest declares none of them for the file that draws.
 */
export const SHARED_MODULE_NAMES = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "@duck/ui",
  "@duck/contracts",
  "zod/v4",
] as const

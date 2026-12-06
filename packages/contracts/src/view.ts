import type { DuckSpec } from "./duck"
import type { Room } from "./room"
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
  subscribe<K extends EventName>(
    event: K,
    handler: (payload: EventPayloads[K]) => void,
  ): () => void
}

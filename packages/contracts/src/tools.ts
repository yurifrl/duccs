import type { z } from "zod"

import type { MessagePart } from "./message"
import type { CoreServices } from "./plugin"
import type { WakeEvent } from "./room"

/** The key a parked call waits on; minted per park and consumed on first use (§5). */
export type WaitKey = string

/** One call the driver made (§5). */
export interface ToolCall {
  id: string
  name: string
  args: unknown
}

/** May a call run again after the process died mid-call, or is it reported interrupted (§5)? */
export type CrashPolicy = "rerun" | "interrupt"

/** A tool's signature, as the model and the engine see it (§5). */
export interface ToolSpec {
  name: string
  description: string
  /** Validated before the call runs. */
  parameters: z.ZodTypeAny
  /** The one crash rule the engine and the core both read (§5). */
  afterCrash: CrashPolicy
  /** A private read or an explicit publication with no other persistent side effects. */
  protected?: boolean
}

/** What a tool returns: model text, the room's part, and optionally a park (§5). */
export interface ToolResult {
  /** Short text the model reads next. */
  output: string
  /** What the room shows. */
  part?: MessagePart
  /** The call holds no process and survives a restart; `until` is epoch ms. */
  park?: { wait: WaitKey; until?: number }
}

/**
 * The folder a duck's own scratch space is at (§7): where `publish` reads a page
 * from and `write_page` leaves one.
 */
export const WORK_MOUNT = "/work"

/** The duck's home folder (§7). */
export const HOME_MOUNT = "/home"

/** The folder a duck's skills live under, one `/skills/<name>` each (§3, §7). */
export const SKILLS_MOUNT = "/skills"

/** The mount the watcher answers from: the room's watched files, wherever they live (§4, §7). */
export const WATCH_MOUNT = "/watch"

/** The mount one skill's folder is at (§3, §7). */
export function skillMount(name: string): string {
  return `${SKILLS_MOUNT}/${name}`
}

/** What a tool is handed when it runs (§5, §7). */
export interface ToolContext {
  roomId: string
  duckId: string
  conversationId: string
  callId: string
  /** Trusted turn metadata, never parsed from model arguments. */
  origin?: WakeEvent
  turnId?: string
  signal?: AbortSignal
  capabilityId?: string
  protected?: boolean
  /**
   * The config of the capability that granted this tool, for this duck (§3, §7):
   * the `config` on the duck's grant, parsed by the capability's own schema. It is
   * `undefined` when no capability granted the tool, so a tool reads its config
   * here instead of looking itself up in the roster.
   */
  config?: unknown
  /**
   * The folders this duck earned (§7), mount path to absolute host folder. A tool
   * joins the mount with a path inside it — `/work`, `/home`, one `/skills/<name>`
   * per skill, `/watch` — and asks for the mount by its constant. A mount the duck
   * did not earn is absent from the record, so presence is the permission.
   */
  mounts: Record<string, string>
  /** Streams a part into the room while the turn still runs. */
  progress(part: MessagePart): void
  services: CoreServices
}

/** What a plugin registers as one tool (§5). */
export interface Tool extends ToolSpec {
  execute(args: unknown, ctx: ToolContext): Promise<ToolResult>
}

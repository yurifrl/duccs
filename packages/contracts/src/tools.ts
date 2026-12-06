import type { z } from "zod"

import type { MessagePart } from "./message"
import type { CoreServices } from "./plugin"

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

/** What a tool is handed when it runs (§5, §7). */
export interface ToolContext {
  roomId: string
  duckId: string
  conversationId: string
  callId: string
  /** The mounts this duck earned, mount path to absolute folder. */
  mounts: Record<string, string>
  /** Streams a part into the room while the turn still runs. */
  progress(part: MessagePart): void
  services: CoreServices
}

/** What a plugin registers as one tool (§5). */
export interface Tool extends ToolSpec {
  execute(args: unknown, ctx: ToolContext): Promise<ToolResult>
}

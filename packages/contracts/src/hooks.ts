import type { DuckSpec, PromptSection } from "./duck"
import type { Message, MessagePart } from "./message"
import type {
  ChangeCursor,
  ChangeRecord,
  PathChoice,
  Room,
  RoomWatch,
  TurnOutcome,
  WakeEvent,
  WakeRequest,
} from "./room"
import type { Surface, SurfaceActionOutcome, SurfaceComment } from "./surface"
import type { ToolCall, ToolResult, WaitKey } from "./tools"

/** Every hook name the bus emits, in the design's order (§2). */
export const HOOK_NAMES = [
  "files.changed",
  "files.complete",
  "files.pick",
  "room.message.posted",
  "duck.wake",
  "duck.turn.settled",
  "prompt.build",
  "tool.before",
  "tool.after",
  "surface.published",
  "surface.action",
  "surface.comment",
  "app.opened",
] as const

export type HookName = (typeof HOOK_NAMES)[number]

/** What each hook hands its handler (§2). */
export interface HookPayloads {
  "files.changed": { change: ChangeRecord; rooms: RoomWatch[] }
  /** The paths a typed prefix could become: the folders and files the disk holds for it (§7). */
  "files.complete": { prefix: string }
  /** Opens the machine's own file dialog for the room's watch list (§2, §7). */
  "files.pick": { roomId: string }
  "room.message.posted": { message: Message; room: Room }
  "duck.wake": { spec: DuckSpec; event: WakeEvent; input: string }
  "duck.turn.settled": {
    duck: DuckSpec
    event?: WakeEvent
    outcome: TurnOutcome
    tokens: number
    costUsd: number
  }
  "prompt.build": { spec: DuckSpec; sections: PromptSection[] }
  "tool.before": { name: string; args: unknown; duck: DuckSpec }
  "tool.after": { call: ToolCall; result: ToolResult }
  "surface.published": { surface: Surface; message: Message }
  "surface.action": {
    surfaceId: string
    version: number
    elementId: string
    name: string
    params: unknown
  }
  "surface.comment": { comment: SurfaceComment; element?: unknown }
  "app.opened": { cursor: ChangeCursor; awayMs: number }
}

/**
 * The hooks and commands whose handler waits for a person instead of a model: the machine's file
 * dialog stays open until it is answered or dismissed. The hook deadline and the connection's
 * command order both step aside for these, so one can be answered minutes later (§2, §7).
 */
export const WAITS_FOR_PERSON: Readonly<Record<string, true>> = { "files.pick": true }

/**
 * The draft each hook threads through its handlers, in the design's order (§2).
 * A handler receives the draft the previous one left and returns a partial one;
 * `undefined` leaves it unchanged. The bus merges object answers per key and
 * concatenates arrays under the same key, which is what lets several plugins
 * each answer one search or append one section. The core commits the draft.
 */
export interface HookDraft {
  "files.changed": { wake: WakeRequest[]; line?: string }
  "files.complete": { choices: PathChoice[] }
  /**
   * The paths the dialog answered, and the reason it could not open when it did
   * not. A failure travels in the draft because the bus skips a handler that
   * throws, and an empty answer would then read as a cancel (§2, §7).
   */
  "files.pick": { paths: string[]; error?: string }
  "room.message.posted": { wake: WakeRequest[] }
  /** `drop` starts false; a handler that drops the wake never runs the turn. */
  "duck.wake": { drop: boolean; input?: string; wake: WakeRequest[] }
  "duck.turn.settled": { wake: WakeRequest[] }
  /** The sections so far; a handler returns the section it adds (§2). */
  "prompt.build": { sections: PromptSection[] }
  /** There is no deny path: a handler rewrites the arguments or parks the call. */
  "tool.before": { args?: unknown; wait?: { key: WaitKey; until?: number } }
  "tool.after": { output?: string; part?: MessagePart }
  "surface.published": { wake: WakeRequest[] }
  "surface.action": { outcome?: SurfaceActionOutcome }
  "surface.comment": { wake: WakeRequest[]; line?: string }
  "app.opened": { wake: WakeRequest[] }
}

/** The draft a hook starts from: empty lists, nothing decided yet (§2). */
const EMPTY_DRAFTS: { [H in HookName]: () => HookDraft[H] } = {
  "files.changed": () => ({ wake: [] }),
  "files.complete": () => ({ choices: [] }),
  "files.pick": () => ({ paths: [] }),
  "room.message.posted": () => ({ wake: [] }),
  "duck.wake": () => ({ drop: false, wake: [] }),
  "duck.turn.settled": () => ({ wake: [] }),
  "prompt.build": () => ({ sections: [] }),
  "tool.before": () => ({}),
  "tool.after": () => ({}),
  "surface.published": () => ({ wake: [] }),
  "surface.action": () => ({}),
  "surface.comment": () => ({ wake: [] }),
  "app.opened": () => ({ wake: [] }),
}

/**
 * A fresh draft for one hook. Every call builds new arrays, so a handler that
 * pushes into the draft it was given cannot leak into the next hook run.
 */
export function emptyDraft<H extends HookName>(name: H): HookDraft[H] {
  return EMPTY_DRAFTS[name]()
}

/**
 * What a hook yields once every handler has run, and therefore what `emit`
 * resolves to. The bus folds handler answers into it: object answers merge per
 * key, arrays under the same key accumulate, and `prompt.build` collects every
 * section a plugin answered, in the draft's order (§2).
 */
export interface HookReturns {
  "files.changed": { wake?: WakeRequest[] }
  "prompt.build": { sections?: PromptSection[] }
  "files.complete": { choices?: PathChoice[] }
  "files.pick": { paths?: string[]; error?: string }
  "room.message.posted": { wake?: WakeRequest[] }
  "duck.wake": { drop?: boolean; input?: string; wake?: WakeRequest[] }
  "duck.turn.settled": { wake?: WakeRequest[] }
  "tool.before": { args?: unknown; wait?: { key: WaitKey; until?: number } }
  "tool.after": { output?: string; part?: MessagePart }
  "surface.published": { wake?: WakeRequest[] }
  "surface.action": SurfaceActionOutcome
  "surface.comment": { wake?: WakeRequest[]; line?: string }
  "app.opened": { wake?: WakeRequest[] }
}

/** A handler may be synchronous or asynchronous, and may decline by returning nothing. */
export type MaybeAsync<T> = T | Promise<T>

export type HookHandler<H extends HookName> = (
  payload: HookPayloads[H],
  draft: HookDraft[H],
) => MaybeAsync<Partial<HookDraft[H]> | undefined>

/** One hook name and one handler: what a plugin registers (§2). */
export type HookSubscription = {
  [H in HookName]: { hook: H; handler: HookHandler<H> }
}[HookName]

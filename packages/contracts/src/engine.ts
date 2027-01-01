import { z } from "zod"

import type { DebugEngine } from "./debug"
import type { DocumentKind, DocumentRetire, DocumentWrite } from "./documents"
import type { ModelRef } from "./duck"
import { type MessagePart, MessagePartSchema } from "./message"
import type { TurnPicture } from "./picture"
import type { CrashPolicy, ToolSpec, WaitKey } from "./tools"

/** An id of one duck's whole history in one room, kept by the engine (§5). */
export type ConversationId = string

/** The id of one turn admitted to the engine (§5). */
export type SubmissionRef = string

/**
 * A parked call as the engine hands it out (§5): the task that holds it and the
 * key minted for the park, together, so answering it takes no second argument.
 */
export interface WaitRef {
  /** The engine task the parked call belongs to. */
  taskId: string
  /** Consumed on the first answer; a later use is a duplicate, not a new turn (§5). */
  key: WaitKey
}

/** A value the engine stores as JSON: what a document body and a page cursor are (§12). */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue }

/** Where the next page of documents starts; taken from the page before it (§12). */
export type DocumentCursor = Readonly<Record<string, JsonValue>>

/** How the engine is configured for one conversation (§5). */
export interface EngineConfig {
  system: string
  tools: ToolSpec[]
  model: ModelRef
}

/** What one turn says to the model (§5): its text, and the pictures its duck is shown. */
export interface EngineInput {
  readonly text: string
  readonly pictures: readonly TurnPicture[]
}

/** One transcript record the engine stores (§5). */
export interface EngineEntry {
  kind: "tool-result" | "message"
  callId?: string
  content: string
  part?: unknown
}

/** One transcript record as a reader sees it (§5). */
export interface ConversationEntry {
  readonly id: string
  readonly kind: "user" | "assistant" | "tool-result" | "message"
  readonly content: string
  readonly callId?: string
  readonly part?: unknown
  /** What the model thought before it wrote an assistant entry, when the provider says (§5). */
  readonly thinking?: string
  /** The tools an assistant entry called, in order (§5). */
  readonly calls?: readonly { readonly callId: string; readonly name: string; readonly args: unknown }[]
  /** How long the tool behind a tool result ran, in ms (§5). */
  readonly durationMs?: number
  /** Set on an assistant entry the model did not finish: it reached its output limit (§5). */
  readonly cutOff?: boolean
}

/** One step a duck took to write a message: a thought, or a tool call with its result (§5, §8). */
export const TurnStepSchema = z.union([
  z.object({ kind: z.literal("thinking"), text: z.string() }),
  z.object({
    kind: z.literal("tool"),
    name: z.string(),
    /** The call's arguments, as one line of JSON. */
    args: z.string(),
    /** What the tool answered; absent when no result was recorded. */
    output: z.string().optional(),
    durationMs: z.number().nonnegative().optional(),
  }),
])
export type TurnStep = z.infer<typeof TurnStepSchema>

/**
 * The steps of one turn, in the order they happened (§5, §8): each thought, and each tool call with
 * the result that answered it. `entries` is the turn's own span of its conversation.
 */
export function stepsOf(entries: readonly ConversationEntry[]): TurnStep[] {
  const results = new Map<string, ConversationEntry>()
  for (const entry of entries) {
    if (entry.kind === "tool-result" && entry.callId !== undefined) results.set(entry.callId, entry)
  }
  const steps: TurnStep[] = []
  for (const entry of entries) {
    if (entry.thinking !== undefined && entry.thinking.trim() !== "") {
      steps.push({ kind: "thinking", text: entry.thinking })
    }
    for (const call of entry.calls ?? []) {
      const result = results.get(call.callId)
      steps.push({
        kind: "tool",
        name: call.name,
        args: JSON.stringify(call.args ?? {}),
        ...(result === undefined ? {} : { output: result.content }),
        ...(result?.durationMs === undefined ? {} : { durationMs: result.durationMs }),
      })
    }
  }
  return steps
}

/**
 * The parts one turn produced (§5, §6): every part the engine recorded that the
 * contracts accept, and the text an assistant entry wrote when it carries none.
 * A part the contracts refuse is dropped rather than failing the turn, so a
 * driver and a test read a turn the same way.
 *
 * `after` is a turn's cursor and it is exclusive, the same rule
 * `EngineReader.entries` keeps (§5): the entry it names belongs to the turn
 * before, so it is skipped here rather than by every caller. A cursor that is
 * not in `entries` means the reader already applied it, and every entry given
 * is new.
 */
export function partsOf(
  entries: readonly ConversationEntry[],
  options: { after?: string } = {},
): MessagePart[] {
  const boundary =
    options.after === undefined ? -1 : entries.findIndex((entry) => entry.id === options.after)
  const parts: MessagePart[] = []
  for (const entry of entries.slice(boundary + 1)) {
    if (entry.part !== undefined) {
      const parsed = MessagePartSchema.safeParse(entry.part)
      if (parsed.success) parts.push(parsed.data)
      continue
    }
    if (entry.kind === "assistant" && entry.content.trim().length > 0) {
      parts.push({ type: "text", text: entry.content })
    }
  }
  return parts
}

/** One call of the round in flight, as it stands right now (§5). */
export interface LiveCall {
  /** Absent until the call's task exists. */
  readonly taskId?: string
  readonly callId: string
  readonly name: string
  readonly state: "pending" | "running" | "sleeping" | "waiting" | "done"
  readonly output?: string
}

/** What a running turn has produced so far (§5): the text as it grows, and the calls of the round. */
export interface LiveTurn {
  readonly text: string
  readonly calls: readonly LiveCall[]
  readonly running: boolean
  /**
   * Set when the newest run ended without an answer (§5): why, in the engine's word (`model_error`,
   * `no_model`, `turn_limit`, …), and its detail, such as the provider's error text. Cleared when
   * the next run starts.
   */
  readonly failure?: { readonly reason: string; readonly detail?: string }
}

/** A call parked right now, as the core reads it to run the tool and answer it (§5). */
export interface ParkedCall {
  readonly conversationId: ConversationId
  /** Names the task and the one-use key; `signal` takes it as it stands (§5). */
  readonly wait: WaitRef
  readonly callId: string
  readonly name: string
  readonly args: unknown
  /** Whether the core may run the tool again after a restart, or must report it interrupted (§5). */
  readonly afterCrash: CrashPolicy
}

/** One stored document as a reader sees it (§12). */
export interface StoredDocument {
  readonly kind: DocumentKind
  readonly id: string
  /** The engine's own counter, so two writes of one body are told apart (§12). */
  readonly version: number
  readonly body: unknown
}

/** What a caller reads from the engine besides writing to it (§5, §12). */
export interface EngineReader {
  /**
   * Transcript records of one conversation, oldest first. `after` is exclusive:
   * the entry it names is not returned, so a turn reads from the last entry of
   * the turn before it without repeating that entry (§5). An unknown id returns
   * from the first record.
   */
  entries(
    conversationId: ConversationId,
    options?: { after?: string; limit?: number },
  ): Promise<ConversationEntry[]>
  /** What a turn has produced so far: the growing text and the calls of the round (§5). */
  live(conversationId: ConversationId): Promise<LiveTurn>
  /** What the engine is waiting on or retrying right now, for the debug views (§5, §11). */
  diagnostics(conversationId: ConversationId): Promise<DebugEngine>
  /** The calls parked right now, waiting on the core to answer them (§5). */
  pending(conversationId: ConversationId): Promise<ParkedCall[]>
  /** Resolves once nothing in the conversation can run, a parked call excepted (§5). */
  idle(conversationId: ConversationId): Promise<void>
  /** One document the core wrote, or `undefined` when it never did (§12). */
  document(kind: DocumentKind, id: string): Promise<StoredDocument | undefined>
  /** The live documents of one kind, with the cursor of the next page (§12). */
  documents(
    kind: DocumentKind,
    options?: { limit?: number; cursor?: DocumentCursor },
  ): Promise<{ items: StoredDocument[]; cursor?: DocumentCursor }>
}

/**
 * A submission admitted in the same commit as its intent (§5): the turn is
 * admitted once, in the transaction, so a restart cannot admit it twice.
 */
export interface AdmittedSubmission {
  conversation: ConversationId
  input: EngineInput
  /** The request id the client awaits; the engine settles it when the turn ends. */
  ref: SubmissionRef
}

/**
 * One commit the engine runs in a transaction: a transcript entry, the
 * documents written beside it, and the submission admitted with them (§5, §12).
 */
export interface CommitUnit {
  conversation: ConversationId
  entry?: EngineEntry
  documents?: DocumentWrite[]
  retires?: DocumentRetire[]
  admitted?: AdmittedSubmission
}

/** A turn-local handle owns its storage and cannot outlive the protected turn. */
export interface TransientEngine extends Engine {
  close(): Promise<void>
}

/** The engine port: the one writer, the only thing that runs a transaction (§5). */
export interface Engine {
  /** Absent when this host cannot guarantee a private in-memory lifetime. */
  transient?(): Promise<TransientEngine>
  configure(conversationId: ConversationId, config: EngineConfig): Promise<void>
  submit(conversationId: ConversationId, input: EngineInput, ref: SubmissionRef): Promise<void>
  commit(unit: CommitUnit): Promise<void>
  /** Answers a parked call; the ref names the task and the one-use key (§5). */
  signal(ref: WaitRef, value: unknown): Promise<void>
  watch(conversationId: ConversationId, onChange: () => void): () => void
  /**
   * Starts a conversation over (§5): what was said in it before is no longer in its context. A
   * conversation that is mid-turn starts over at the turn's next boundary.
   */
  reset(conversationId: ConversationId): Promise<void>
  /** Transcripts, live state, parked calls and documents the caller reads (§5, §12). */
  readonly reader: EngineReader
  /** Startup recovery: continue what the last process left (§5). */
  resume(): Promise<void>
}

/** A value a SQLite statement binds (§12). */
export type SqlValue = null | number | bigint | string | Uint8Array

/** SQL a transaction handle runs; asynchronous, so one adapter serves any runtime (§12). */
export interface HostExecutor {
  /** SQL text, possibly several statements, without bindings. */
  exec(sql: string): Promise<void>
  /** One statement with positional bindings. */
  run(sql: string, ...params: SqlValue[]): Promise<void>
  /** One row, or `undefined` when the statement matched none. */
  get<T extends object>(sql: string, ...params: SqlValue[]): Promise<T | undefined>
  /** Every row the statement matched. */
  all<T extends object>(sql: string, ...params: SqlValue[]): Promise<T[]>
}

/**
 * The one database file (§12), as the core writes its own tables through it.
 * The engine's tables open on the same handle, so one commit writes a transcript
 * entry and a document together.
 */
export interface HostDatabase extends HostExecutor {
  /** A lost storage session must be reopened before it can serve the workspace again. */
  readonly invalidated?: AbortSignal
  /** Runs the callback in one transaction, rolling it back when the callback rejects. */
  transaction<T>(callback: (transaction: HostExecutor) => Promise<T>): Promise<T>
  close(): Promise<void>
}

/**
 * The database as the composition root holds it (§5, §12): the engine's tables
 * and the core's share one file, and `host` is the core's way into it.
 */
export interface EngineStorage {
  readonly host: HostDatabase
}

/** A transcript entry, for a caller that validates what it built. */
export const EngineEntrySchema = z.object({
  kind: z.enum(["tool-result", "message"]),
  callId: z.string().min(1).optional(),
  content: z.string(),
  part: z.unknown().optional(),
})

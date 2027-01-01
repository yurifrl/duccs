import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/chord/context"
import { Harness, MemoryStorage, createRegistry, defineExtension } from "@earendil-works/pi-durable"
import type {
  Conversation,
  ConversationId as EngineConversationId,
  EntryId,
  Harness as EngineHarness,
  LiveState,
  Registry,
  Storage,
  TaskId,
  ToolRegistration,
} from "@earendil-works/pi-durable"
import type {
  CommitUnit,
  ConversationEntry,
  ConversationId,
  Engine,
  EngineConfig,
  EngineEntry,
  EngineInput,
  EngineReader,
  EngineStorage,
  ParkedCall,
  SubmissionRef,
  WaitRef,
} from "@duck/contracts"

import { openEngineStorage, tablesOf, type EngineStorageOptions, type EngineTables } from "./database"
import { conversationLinks, listDocuments, readConversationLink, readDocument } from "./documents"
import { createModelCatalog, type EngineModels } from "./model"
import { applyUnit } from "./transactions"
import { Answer, AnswerValueSchema, parkOf, registerTool } from "./tools"
import { diagnosticsView, entryView, liveView } from "./view"

export { openEngineStorage, type EngineStorageOptions }

/** A failure the engine reports instead of hiding (§5). */
export interface EngineReport {
  readonly kind: string
  readonly extension?: string
  readonly conversationId?: string
  readonly error: unknown
}

/** What the engine needs to open: the one database, a model catalog, and what the core wants to hear about (§5). */
export interface EngineInit {
  /** The shared storage handle: one connection, the core's way in, and the engine's tables in it (§12). */
  readonly storage: EngineStorage
  readonly transient?: Engine["transient"]
  /** The model catalog the core built; an empty one is fine for a process that only replays transcripts. */
  readonly models?: EngineModels
  readonly now?: () => number
  readonly report?: (report: EngineReport) => void
}

/** The port's engine, plus the one thing the port leaves to whoever opened it: closing (§5, §12). */
export interface EngineHandle extends Engine {
  readonly reader: EngineReader
  close(): Promise<void>
}

/**
 * Build the engine over an open database (§5). The composition root calls this once; every conversation the core asks
 * for is created here, linked by a durable row so a duck's history survives a restart.
 */
export async function createEngine(init: EngineInit): Promise<EngineHandle> {
  return openHarness(init, tablesOf(init.storage), init.storage)
}

/** Private turns have the same harness as persistent turns, without a host database. */
export async function openTransientEngine(models: EngineModels): Promise<EngineHandle> {
  return openHarness({ models }, { storage: new MemoryStorage() })
}

async function openHarness(
  init: Omit<EngineInit, "storage">,
  { storage, invalidated }: EngineTables,
  handle?: EngineStorage,
): Promise<EngineHandle> {
  const context = BACKGROUND_CONTEXT
  const registry = createRegistry()
  const harness = await Harness.open(
    storage,
    {
      models: init.models ?? createModelCatalog(),
      registry,
      now: init.now,
      onReport: (report) => {
        init.report?.({
          kind: report.kind,
          extension: "extension" in report ? report.extension : undefined,
          conversationId:
            "conversationId" in report ? String(report.conversationId) : undefined,
          error: report.error,
        })
      },
    },
    context,
  )
  // Closing seals Pi's cache synchronously. Never wait on its asynchronous drain from
  // inside a database transaction, since the drain itself may need that connection.
  if (invalidated?.aborted) {
    await harness.close(context)
    invalidated.throwIfAborted()
  }
  invalidated?.addEventListener("abort", () => {
    void harness.close(context).catch((error) => init.report?.({ kind: "storage_failed", error }))
  }, { once: true })
  const engine = new PiEngine(harness, storage, context, registry, handle)
  return init.transient ? Object.assign(engine, { transient: init.transient }) : engine
}

/** One `Engine` over one harness (§5): the only place in the product that knows pi-durable exists. */
class PiEngine implements EngineHandle {
  readonly reader: EngineReader

  readonly #harness: EngineHarness
  readonly #storage: Storage
  readonly #context: Context
  readonly #registry: Registry
  readonly #handle?: EngineStorage
  readonly #links = new Map<string, Promise<Conversation>>()
  readonly #watchers = new Map<string, Set<() => void>>()

  constructor(
    harness: EngineHarness,
    storage: Storage,
    context: Context,
    registry: Registry,
    handle?: EngineStorage,
  ) {
    this.#harness = harness
    this.#storage = storage
    this.#context = context
    this.#registry = registry
    this.#handle = handle
    this.reader = {
      entries: async (conversationId, options) => {
        const conversation = await this.#resolve(conversationId)
        const page = await conversation.entries(
          {
            order: "ascending",
            // The transcript takes the core's cursor as its own; it is compared with the engine's ids and never parsed,
            // so it carries the brand only; nothing else types it (§5).
            minEntryId: options?.after as unknown as EntryId | undefined,
          },
          options?.limit ?? 200,
          undefined,
          context,
        )
        const views: ConversationEntry[] = []
        for (const record of page.items) {
          const view = entryView(record)
          if (view !== undefined) views.push(view)
        }
        // The engine's `minEntryId` is a floor, so the cursor entry comes back with the
        // new ones; `after` is a boundary in the contract, so it is dropped here once
        // instead of by every caller (§5).
        if (options?.after !== undefined && views[0]?.id === options.after) views.shift()
        return views
      },
      live: async (conversationId) => {
        const conversation = await this.#resolve(conversationId)
        const watch = await conversation.watch(context)
        const state = watch.value.docs["pi.live"] as unknown as LiveState | undefined
        await watch.stop()
        return liveView(state)
      },
      diagnostics: async (conversationId) => {
        const conversation = await this.#resolve(conversationId)
        const watch = await conversation.watch(context)
        const state = watch.value.docs["pi.live"] as unknown as LiveState | undefined
        await watch.stop()
        return diagnosticsView(state)
      },
      pending: (conversationId) => this.#pending(conversationId),
      idle: async (conversationId) => {
        const conversation = await this.#resolve(conversationId)
        // A parked call is live, so this waits for an answer; a caller that only wants to know what is left reads
        // `pending` instead (§5).
        await conversation.waitForIdle(context)
      },
      document: async (kind, id) => {
        const document = await readDocument(this.#harness, kind, id, context)
        return document
      },
      documents: (kind, options) =>
        listDocuments(
          this.#storage,
          this.#harness,
          kind,
          options?.limit ?? 100,
          options?.cursor,
          context,
        ),
    }
  }

  async configure(conversationId: ConversationId, config: EngineConfig): Promise<void> {
    const conversation = await this.#resolve(conversationId)
    const tools: ToolRegistration[] = config.tools.map(registerTool)
    // A conversation's tools are an extension of its own, named for it, so two conversations never offer each other's
    // tools (§5). Installing by name replaces it in place, which is how a re-configure swaps the set.
    const extension = defineExtension({ name: `duck:${conversationId}`, tools })
    this.#registry.install(extension)
    await conversation.configure(
      {
        model: { provider: config.model.provider, modelId: config.model.model },
        thinkingLevel: config.model.thinking,
        instructions: config.system,
        extensions: [extension],
      },
      this.#context,
    )
  }

  async submit(conversationId: ConversationId, input: EngineInput, ref: SubmissionRef): Promise<void> {
    const conversation = await this.#resolve(conversationId)
    // The model gets the text alone for now: `input.pictures` is not sent, here or in `commit`.
    // The ref is the request id, so a turn the last process admitted is the same turn after a restart (§5).
    await conversation.submit({ type: "input", content: input.text, requestId: ref }, this.#context)
  }

  async reset(conversationId: ConversationId): Promise<void> {
    const conversation = await this.#resolve(conversationId)
    await conversation.reset(undefined, this.#context)
  }

  async commit(unit: CommitUnit): Promise<void> {
    const conversation = await this.#resolve(unit.conversation)
    const admitted = unit.admitted
    if (admitted !== undefined && admitted.conversation !== unit.conversation) {
      throw new TypeError(
        `engine: ${admitted.ref} admits a turn into ${admitted.conversation}, not ${unit.conversation}`,
      )
    }
    // A result for a call that still waits answers it instead of being recorded (§5). That answer reads the call's
    // task, so it takes its own transaction: the admission below must be the commit's first table write.
    const delivered = await this.#deliver(unit.conversation, unit.entry)
    await conversation.commit(async (tx) => {
      await applyUnit(
        tx,
        conversation.id,
        unit,
        // A delivered result is the call's own message, which the engine writes when the tool returns (§5).
        delivered ? undefined : unit.entry,
        // The turn is admitted in this transaction, so a commit that never lands leaves no turn behind and one that
        // lands cannot be admitted twice by a restart (§5).
        admitted === undefined
          ? undefined
          : () =>
              conversation.admit(tx, {
                type: "input",
                content: admitted.input.text,
                requestId: admitted.ref,
              }),
      )
    }, this.#context)
    // An admitted turn is work, and the engine only runs work once scheduling is on: `submit` turns it on itself, and a
    // turn this commit admitted must run too. It is idempotent, and returning here is the point — the turn runs after
    // the commit, not inside it (§5).
    if (admitted !== undefined) this.#harness.resume()
  }

  /**
   * Answer the parked call a core result belongs to, while it still waits: `true` when the result was that answer (§5).
   * A result whose call is gone is recorded instead, so nothing a tool produced is lost.
   */
  async #deliver(conversationId: ConversationId, entry: EngineEntry | undefined): Promise<boolean> {
    if (entry === undefined || entry.kind !== "tool-result" || entry.callId === undefined) return false
    const call = (await this.#pending(conversationId)).find(
      (parked) => parked.callId === entry.callId,
    )
    if (call === undefined) return false
    await this.signal(call.wait, { output: entry.content, part: entry.part })
    return true
  }

  async signal(ref: WaitRef, value: unknown): Promise<void> {
    // A malformed answer is refused here, where the caller can act on it, instead of waking a call with nothing to read.
    const answer = AnswerValueSchema.safeParse(value)
    if (!answer.success) {
      throw new TypeError(
        `engine: the answer to ${ref.taskId} is not a tool result: ${answer.error.message}`,
      )
    }
    // The engine stores signals as JSON, so a part the caller left out is absent rather than set to `undefined`.
    const payload = answer.data.part === undefined ? { output: answer.data.output } : answer.data
    // The wire carries text. Pi keys its task records by numeric ID on every backend.
    const taskId = Number(ref.taskId)
    if (!Number.isSafeInteger(taskId) || taskId < 1 || String(taskId) !== ref.taskId) {
      throw new TypeError("engine: invalid task ID")
    }
    const result = await this.#harness.signal(
      taskId as TaskId,
      Answer,
      ref.key,
      payload,
      this.#context,
    )
    if (result !== "delivered" && result !== "duplicate") {
      throw new Error(`engine: the call on ${ref.taskId} cannot take its answer (${result})`)
    }
  }

  watch(conversationId: ConversationId, onChange: () => void): () => void {
    const listeners = this.#watchers.get(conversationId) ?? new Set<() => void>()
    listeners.add(onChange)
    this.#watchers.set(conversationId, listeners)
    if (listeners.size === 1) void this.#observe(conversationId)
    return () => {
      const current = this.#watchers.get(conversationId)
      current?.delete(onChange)
      if (current?.size === 0) this.#watchers.delete(conversationId)
    }
  }

  /**
   * Start recovery and return once the engine is quiescent (§5): every task that can run without an outside signal has
   * run, and what is left is settled or parked — a call that was parked when the process died is still parked, so this
   * never waits on it, and `reader.pending` reports it. A deadline or timer armed in the future is a sleep, not work:
   * it does not hold this call, which resumes when the timer's task runs after the host wakes the process.
   */
  async resume(): Promise<void> {
    // Watching the graph before scheduling starts means no change lands unseen; the loop then asks `wake()` after each
    // change instead of polling, since a change is what can make the engine quiescent (§5).
    const graph = await this.#harness.watchTaskGraph(this.#context)
    const changes = new Changes()
    graph.start(async (call) => {
      if (call.kind === "value") changes.bump()
    })
    try {
      this.#harness.resume()
      // `wake()` reports what the last scheduling pass decided, and the first pass of a resumed engine runs after this
      // line yields; reading it before that would answer for the engine as it was before recovery (§5).
      await new Promise((resolve) => setTimeout(resolve, 0))
      for (;;) {
        const seen = changes.seen
        if (!this.#harness.wake().active) return
        await changes.next(seen)
      }
    } finally {
      await graph.stop()
    }
  }

  async close(): Promise<void> {
    // The engine's tables go first so their claims are released; the connection is the root's and closes last (§12).
    try {
      await this.#harness.close(this.#context)
    } finally {
      try {
        await this.#storage.close(this.#context)
      } finally {
        await this.#handle?.host.close()
      }
    }
  }

  /** Attach the synchronous observer that feeds readers and watch listeners (§5). */
  async #observe(conversationId: ConversationId): Promise<void> {
    const conversation = await this.#resolve(conversationId)
    await this.#harness.observeConversation(
      conversation.id,
      {
        advance: (call) => {
          if (call.kind !== "value") return
          for (const listener of this.#watchers.get(conversationId) ?? []) listener()
        },
        end: () => undefined,
      },
      this.#context,
    )
  }

  async #pending(conversationId: ConversationId): Promise<ParkedCall[]> {
    const conversation = await this.#resolve(conversationId)
    const inspection = await this.#harness.inspect(this.#context)
    const calls: ParkedCall[] = []
    for (const task of inspection.tasks) {
      if (task.record.kind !== "pi.tool") continue
      if (task.record.conversationId !== conversation.id) continue
      const parked = parkOf(task.record)
      if (parked === undefined) continue
      calls.push({
        conversationId,
        callId: parked.callId,
        name: parked.name,
        args: parked.args,
        afterCrash: parked.afterCrash,
        wait: { taskId: String(task.record.id), key: parked.wait },
      })
    }
    return calls
  }

  /** The conversation the core names, created and linked to it on first use (§5): the id must survive restarts. */
  async #resolve(conversationId: ConversationId): Promise<Conversation> {
    const known = this.#links.get(conversationId)
    if (known !== undefined) return known
    const pending = this.#find(conversationId)
    this.#links.set(conversationId, pending)
    try {
      return await pending
    } catch (error) {
      this.#links.delete(conversationId)
      throw error
    }
  }

  async #find(conversationId: ConversationId): Promise<Conversation> {
    const linked = await readConversationLink(this.#harness, conversationId, this.#context)
    if (linked !== undefined) {
      // The row holds the numeric id the engine minted; it brands it for its own lookups and nothing else reads it.
      const found = await this.#harness.conversation(
        linked as unknown as EngineConversationId,
        this.#context,
      )
      if (found !== undefined) return found
    }
    return this.#harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        init: async (tx, engineId) => {
          const draft = await tx.doc(conversationLinks, conversationId, null)
          draft.engine = engineId
        },
      },
      this.#context,
    )
  }
}

/** A count of notifications with a promise for the next one: the loop reads what it saw, then waits for more (§5). */
class Changes {
  #seen = 0
  #waiters: (() => void)[] = []

  get seen(): number {
    return this.#seen
  }

  bump(): void {
    this.#seen += 1
    for (const wake of this.#waiters.splice(0)) wake()
  }

  next(seen: number): Promise<void> {
    if (this.#seen > seen) return Promise.resolve()
    return new Promise((resolve) => {
      this.#waiters.push(resolve)
    })
  }
}

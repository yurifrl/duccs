import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

import type {
  ConversationEntry,
  CoreServices,
  CrashPolicy,
  DocumentKind,
  DuckSpec,
  Engine,
  EngineConfig,
  EngineInput,
  HostDatabase,
  HostExecutor,
  PageServer,
  ProviderSource,
  SqlValue,
  StoredDocument,
  SurfacePort,
  WaitRef,
} from "@duck/contracts"

import { DuckSpecSchema, MODEL_DRIVER_ID } from "@duck/contracts"

import { createLogger, type Logger, scopedLog } from "./log"

/**
 * What the tests share: a throwaway folder for one test's data, a logger that writes nothing
 * to the console, a wait for work that lands after the call that started it, a
 * database handle, and two engines — one that does nothing and one that scripts
 * its turns. Nothing here is part of the core.
 */

export interface TempProject {
  root: string
  done(): void
}

export function tempProject(): TempProject {
  // The real path: macOS reaches its temp folder through a link, and a workspace refuses a path
  // that does, so a test would be refused for where the computer keeps scratch files.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "duck-core-")))
  return { root, done: () => rmSync(root, { recursive: true, force: true }) }
}

/** Bytes the picture store takes for a PNG: its signature, padded to the size asked for. */
export function pictureBytes(size = 64): Buffer {
  const bytes = Buffer.alloc(size, 7)
  bytes.write("\x89PNG\r\n\x1a\n", "latin1")
  return bytes
}

/** The core's logger with the console sink off, so a test's output stays readable. */
export function quietLogger(): Logger {
  return createLogger({ sink: () => {} })
}

/** Waits until `ready` holds; throws with `label` once `timeoutMs` passes. */
export async function waitFor(
  ready: () => boolean,
  label: string,
  timeoutMs = 1000,
): Promise<void> {
  const started = Date.now()
  while (!ready()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`)
    const { promise, resolve } = Promise.withResolvers<void>()
    setTimeout(resolve, 1)
    await promise
  }
}

/**
 * The host side of the engine's one database, in memory or in a file the test
 * owns; a file is what the copy-before-migrating path needs.
 */
export function testHost(file?: string): HostDatabase {
  const db = new DatabaseSync(file ?? ":memory:")
  const executor: HostExecutor = {
    async exec(sql) {
      db.exec(sql)
    },
    async run(sql, ...params: SqlValue[]) {
      db.prepare(sql).run(...params)
    },
    async get<T extends object>(sql: string, ...params: SqlValue[]) {
      return db.prepare(sql).get(...params) as T | undefined
    },
    async all<T extends object>(sql: string, ...params: SqlValue[]) {
      return db.prepare(sql).all(...params) as T[]
    },
  }
  return {
    ...executor,
    async transaction<T>(callback: (transaction: HostExecutor) => Promise<T>): Promise<T> {
      db.exec("BEGIN IMMEDIATE")
      try {
        const value = await callback(executor)
        db.exec("COMMIT")
        return value
      } catch (error) {
        db.exec("ROLLBACK")
        throw error
      }
    },
    async close() {
      db.close()
    },
  }
}

/** An engine that accepts every call and does nothing: the port, not a run. */
export function fakeEngine(): Engine {
  return {
    configure: async () => {},
    submit: async () => {},
    commit: async () => {},
    signal: async () => {},
    watch: () => () => {},
    reset: async () => {},
    resume: async () => {},
    reader: {
      entries: async () => [],
      live: async () => ({ text: "", calls: [], running: false }),
      diagnostics: async () => ({ running: false, nestedCalls: 0, compactions: 0 }),
      pending: async () => [],
      idle: async () => {},
      document: async () => undefined,
      documents: async () => ({ items: [] }),
    },
  }
}

/** One call the scripted engine parks so the core's pipeline runs it (§5). */
export interface ScriptedCall {
  conversationId: string
  callId: string
  name: string
  args: unknown
  afterCrash?: CrashPolicy
}

/** What the scripted engine remembers, so a test can assert on it. */
export interface ScriptedEngine extends Engine {
  /** Every turn it was asked to run, in order. */
  readonly turns: { conversation: string; input: string; pictures: EngineInput["pictures"]; ref: string }[]
  /** Every configuration it was given, in order. */
  readonly configs: { conversation: string; config: EngineConfig }[]
  /** Every answer the core signalled, in order. */
  readonly signals: { ref: WaitRef; value: unknown }[]
  /** The documents it has, as the engine port sees them. */
  readonly stored: Map<string, StoredDocument>
  /** What the next turn of one conversation says. */
  say(conversationId: string, text: string): void
  /** Makes the next turn of one conversation end at the model's output limit, having said this. */
  cutOff(conversationId: string, text: string): void
  /** Parks one call for the next drain of its conversation. */
  park(call: ScriptedCall): void
  /** Makes the next commit fail, as a rolled-back transaction does (§12). */
  failNextCommit(reason?: string): void
}

/**
 * An engine that behaves like the port's contract without a model: a submitted
 * turn writes the text it was scripted with, a commit lands its documents, and
 * parked calls wait for the core to answer them.
 */
export function scriptedEngine(): ScriptedEngine {
  const turns: ScriptedEngine["turns"] = []
  const configs: ScriptedEngine["configs"] = []
  const signals: ScriptedEngine["signals"] = []
  const stored = new Map<string, StoredDocument>()
  const versions = new Map<string, number>()
  const entries = new Map<string, ConversationEntry[]>()
  const parked = new Map<string, { call: Required<ScriptedCall>; wait: WaitRef }[]>()
  const scripts = new Map<string, string>()
  const cutOffs = new Set<string>()
  let counter = 0

  function append(conversationId: string, entry: Omit<ConversationEntry, "id">): void {
    counter += 1
    const list = entries.get(conversationId) ?? []
    list.push({ id: `entry_${counter}`, ...entry })
    entries.set(conversationId, list)
  }
  let failing: string | undefined
  /** Turns waiting for their conversation to run out of parked calls (§5). */
  const idleWaiters = new Map<string, (() => void)[]>()

  /**
   * A parked call is live, so `idle` waits while one is unanswered — the port's
   * own rule (§5). Waking the waiters here is what makes the core's turn loop
   * answer a call instead of waiting for a turn that can no longer progress.
   */
  function waitIdle(conversationId: string): Promise<void> {
    if ((parked.get(conversationId) ?? []).length === 0) return Promise.resolve()
    return new Promise((resolve) => {
      idleWaiters.set(conversationId, [...(idleWaiters.get(conversationId) ?? []), resolve])
    })
  }

  function bumpIdle(conversationId: string): void {
    if ((parked.get(conversationId) ?? []).length > 0) return
    for (const wake of idleWaiters.get(conversationId) ?? []) wake()
    idleWaiters.delete(conversationId)
  }

  function conversationEntries(conversationId: string): ConversationEntry[] {
    return entries.get(conversationId) ?? []
  }

  return {
    turns,
    configs,
    signals,
    stored,

    say(conversationId, text) {
      scripts.set(conversationId, text)
    },

    cutOff(conversationId, text) {
      scripts.set(conversationId, text)
      cutOffs.add(conversationId)
    },

    park(call) {
      counter += 1
      const list = parked.get(call.conversationId) ?? []
      list.push({
        call: { afterCrash: "rerun", ...call },
        wait: { taskId: `task_${counter}`, key: `wait_${counter}` },
      })
      parked.set(call.conversationId, list)
    },

    async configure(conversationId, config) {
      configs.push({ conversation: conversationId, config })
    },

    async submit(conversationId, input, ref) {
      turns.push({ conversation: conversationId, input: input.text, pictures: input.pictures, ref })
      const text = scripts.get(conversationId) ?? "ok"
      scripts.delete(conversationId)
      append(conversationId, {
        kind: "assistant",
        content: text,
        ...(cutOffs.delete(conversationId) ? { cutOff: true } : {}),
      })
    },

    failNextCommit(reason = "the commit was rolled back") {
      failing = reason
    },

    async commit(unit) {
      if (failing !== undefined) {
        const reason = failing
        failing = undefined
        // Nothing lands: the caller sees the rollback it would see from SQLite (§12).
        throw new Error(reason)
      }
      if (unit.entry?.kind === "tool-result" && unit.entry.callId !== undefined) {
        // A delivered result is the parked call's answer, as the adapter treats it (§5).
        const list = parked.get(unit.conversation) ?? []
        parked.set(
          unit.conversation,
          list.filter((held) => held.call.callId !== unit.entry?.callId),
        )
        bumpIdle(unit.conversation)
      }
      for (const write of unit.documents ?? []) {
        const key = `${write.kind}\u0000${write.id}`
        const version = (versions.get(key) ?? 0) + 1
        versions.set(key, version)
        stored.set(key, { kind: write.kind, id: write.id, version, body: write.body })
      }
      for (const retire of unit.retires ?? []) {
        stored.delete(`${retire.kind}\u0000${retire.id}`)
      }
      if (unit.entry !== undefined) {
        append(unit.conversation, {
          kind: unit.entry.kind,
          content: unit.entry.content,
          ...(unit.entry.callId === undefined ? {} : { callId: unit.entry.callId }),
          ...(unit.entry.part === undefined ? {} : { part: unit.entry.part }),
        })
      }
    },

    async signal(ref, value) {
      signals.push({ ref, value })
      for (const [conversationId, list] of parked) {
        const index = list.findIndex(
          (held) => held.wait.taskId === ref.taskId && held.wait.key === ref.key,
        )
        if (index < 0) continue
        list.splice(index, 1)
        parked.set(conversationId, list)
        bumpIdle(conversationId)
        return
      }
    },

    watch: () => () => {},
    // Starting over drops what the conversation held, as the engine's new context does (§5).
    reset: async (conversationId) => {
      entries.delete(conversationId)
    },
    resume: async () => {},

    reader: {
      async entries(conversationId, options = {}) {
        const list = conversationEntries(conversationId)
        const start =
          options.after === undefined ? 0 : list.findIndex((e) => e.id === options.after) + 1
        const slice = list.slice(start < 0 ? list.length : start)
        return options.limit === undefined ? slice : slice.slice(0, options.limit)
      },
      async live() {
        return { text: "", calls: [], running: false }
      },
      async diagnostics() {
        return { running: false, nestedCalls: 0, compactions: 0 }
      },
      async pending(conversationId) {
        return (parked.get(conversationId) ?? []).map((held) => ({
          conversationId,
          wait: held.wait,
          callId: held.call.callId,
          name: held.call.name,
          args: held.call.args,
          afterCrash: held.call.afterCrash,
        }))
      },
      idle(conversationId) {
        return waitIdle(conversationId)
      },
      async document(kind: DocumentKind, id: string) {
        return stored.get(`${kind}\u0000${id}`)
      },
      async documents(kind) {
        const items = [...stored.values()].filter((document) => document.kind === kind)
        return { items }
      },
    },
  }
}

/** Page URLs for a plugin's files, a published page and a preview; `publish` writes nothing. */
export function fakePages(): PageServer {
  return {
    file: (pluginId, path) => `core://${pluginId}/${path}`,
    page: (roomId, surfaceId, version) => `core://${roomId}/${surfaceId}/${version}`,
    publish: () => {},
    preview: (entryId) => `core://preview/${entryId}`,
  }
}

/** The surface store, with no surface behind it: a capability in a test owns its own (§6). */
export function fakeSurfaces(): SurfacePort {
  const nothing = async () => {
    throw new Error("no surfaces in this test")
  }
  return {
    create: nothing,
    write: nothing,
    draft: nothing,
    promote: async () => [],
    read: async () => undefined,
    versions: async () => [],
    list: async () => [],
    listTabs: async () => [],
  }
}

/** A socket, as the connection sees one: text out, close recorded. */
export interface TestSocket {
  send(text: string): void
  close(code?: number, reason?: string): void
  /** The frames the core sent, parsed. */
  frames: {
    v: number
    type: string
    id?: string
    ok?: boolean
    payload?: unknown
    /** A refused command's own code and line (§11). */
    error?: { code: string; message: string }
  }[]
  /** Every close, in order. */
  closes: { code?: number; reason?: string }[]
}

export function testSocket(): TestSocket {
  const frames: TestSocket["frames"] = []
  const closes: TestSocket["closes"] = []
  return {
    frames,
    closes,
    send(text) {
      frames.push(JSON.parse(text) as TestSocket["frames"][number])
    },
    close(code, reason) {
      closes.push({ code, reason })
    },
  }
}

/** The services a plugin is handed, with ports that answer nothing (§2). */
export function fakeServices(engine: Engine = fakeEngine()): CoreServices {
  return {
    ids: {
      drivers: [],
      tools: [],
      capabilities: [],
      renderers: [],
      tabTypes: [],
      triggers: [],
      promptSections: [],
      saveTargets: [],
      marketSources: [],
      providers: [],
      hooks: [],
      tasks: [],
    },
    unload: () => {},
    log: scopedLog(quietLogger(), "fake"),
    engine,
    harness: {
      open: async () => ({
        system: "",
        tools: [],
        mounts: {},
        call: async () => ({ output: "" }),
        say: () => {},
      }),
    },
    pages: fakePages(),
    surfaces: fakeSurfaces(),
    watch: {
      lists: async () => [],
      onListsChanged: () => () => {},
      setList: async () => {},
      state: async () => ({ files: [] }),
      saveState: async () => {},
      openCard: async () => "message_1",
      settleCard: async () => {},
      noteDigest: async () => {},
      report: () => {},
    },
    ducks: {
      roster: async () => [],
      call: async () => ({ kind: "refused", reason: "no ducks in this test" }),
      handOff: async () => ({ kind: "refused", reason: "no ducks in this test" }),
      explain: async () => {},
      get: async () => undefined,
      save: async () => {},
    },
    turns: { run: async () => [] },
    paths: {
      dataDir: "/tmp/ducc",
      database: "/tmp/ducc/duck.db",
      lock: "/tmp/ducc/duck.lock",
      rooms: "/tmp/ducc/rooms",
      ducks: "/tmp/ducc/ducks",
      plugins: "/tmp/ducc/plugins",
      skills: "/tmp/ducc/skills",
      market: "/tmp/ducc/market",
      pub: "/tmp/ducc/pub",
      pictures: "/tmp/ducc/pictures",
      configDir: "/tmp/ducc",
      settingsFile: "/tmp/ducc/settings.json",
    },
    state: {
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
      list: async () => [],
    },
    commands: { define: () => {}, register: () => {} },
    save: {
      targets: () => [],
      run: async () => ({ path: "" }),
    },
    skills: {
      installed: async () => [],
      pathOf: async () => undefined,
      changed: () => {},
    },
    market: {
      sources: () => [],
      resolve: async () => ({
        id: "stub",
        kind: "skill" as const,
        name: "stub",
        tagline: "",
        description: "",
        author: "",
        license: "",
        tags: [],
        source: { git: "", ref: "" },
        tier: "community" as const,
      }),
      plugins: async () => [],
    },
    plugins: {
      load: async (_dir: string) => ({
        ok: false as const,
        failure: {
          dir: _dir,
          origin: "bundled" as const,
          stage: "manifest" as const,
          reason: "not in this test",
        },
      }),
      unload: async () => {},
      list: async () => [],
    },
    renderers: { get: () => undefined },
    tabTypes: { get: () => undefined },
  }
}

/** One valid duck spec, so a test that is not about the schema keeps its shape (§3). */
export function duckSpec(overrides: Partial<DuckSpec> = {}): DuckSpec {
  return DuckSpecSchema.parse({
    id: "duck_1",
    name: "quack",
    title: "Quack",
    description: "Explains things.",
    color: "#f5c518",
    origin: "custom",
    instructions: "Explain with a diagram.",
    blind: false,
    skills: [],
    capabilities: [],
    caresAbout: [],
    routines: [],
    tabs: { names: {} },
    limits: {
      maxTurns: 4,
      duckCallDepth: 1,
      turnTimeoutMs: 120_000,
      budgetUsd: 1,
      compaction: { reserveTokens: 1000, keepRecentTokens: 2000 },
    },
    ...overrides,
  })
}

/**
 * The engine's own provider source, as the composition root seeds one (§3): every provider it lists
 * runs on the bundled loop. A test that resolves a duck needs one, because resolution refuses a duck
 * whose model names a provider no source lists.
 */
export function engineSource(providerIds: readonly string[]): ProviderSource {
  return {
    id: "engine",
    async list() {
      return providerIds.map((id) => ({
        id,
        name: id,
        driver: MODEL_DRIVER_ID,
        key: { saved: false },
        status: { state: "connected" as const, line: "test provider" },
        models: [],
      }))
    },
  }
}

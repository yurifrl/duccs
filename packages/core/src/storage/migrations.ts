import { existsSync, readdirSync, unlinkSync } from "node:fs"
import { basename, dirname, join } from "node:path"

import {
  DOCUMENT_KINDS,
  type HostDatabase,
  type HostExecutor,
  SCHEMA_VERSION,
  SchemaVersionRowSchema,
} from "@duck/contracts"

import type { Logger } from "../log"

/**
 * The core's own tables, their version row and the copy taken before they move
 * (§12). The engine owns the file; this module only runs SQL on the handle the
 * composition root handed over, so the core opens nothing.
 *
 * A migration runs in one transaction together with the version write, so a
 * step that throws rolls back and the live file is unchanged. Before a step
 * runs, the file is copied with `VACUUM INTO` beside itself, three copies kept.
 */

/** One step: the schema change and the version it brings the file to. */
export interface Migration {
  version: number
  up: string
}

const VERSION_TABLE = "schema_version"
const DEFAULT_KEEP_BACKUPS = 3

const DOCUMENT_TABLES = `
      CREATE TABLE IF NOT EXISTS document_kinds (
        kind TEXT PRIMARY KEY,
        version INTEGER NOT NULL CHECK (version >= 1)
      );
      CREATE TABLE IF NOT EXISTS surface_body (
        hash TEXT PRIMARY KEY,
        body TEXT NOT NULL
      );
`

/** Insertion order breaks ties for deliveries admitted in the same millisecond.
 * SQLite supplies rowid. PostgreSQL needs an explicit identity column. */
function deliveryTables(orderColumn: string) {
  return `
      CREATE TABLE IF NOT EXISTS delivery (
        id TEXT PRIMARY KEY,${orderColumn}
        room_id TEXT NOT NULL,
        duck_id TEXT NOT NULL,
        event_kind TEXT NOT NULL,
        event_id TEXT NOT NULL,
        cause TEXT NOT NULL,
        caused_by TEXT,
        why TEXT NOT NULL,
        lane TEXT NOT NULL,
        resumable INTEGER NOT NULL,
        state TEXT NOT NULL,
        queue TEXT NOT NULL,
        hook TEXT,
        tokens INTEGER NOT NULL,
        cost_usd DOUBLE PRECISION NOT NULL,
        timings TEXT NOT NULL,
        at BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS delivery_room_at ON delivery (room_id, at);
      CREATE INDEX IF NOT EXISTS delivery_state ON delivery (state);
  `
}

// The initial delivery schema is already installed on existing PostgreSQL
// workspaces. Keep new tables in their own replay-safe step on both engines.
const DELIVERY_DECISIONS: Migration = {
  version: 6,
  up: `
      CREATE TABLE IF NOT EXISTS delivery_decision (
        delivery_id TEXT PRIMARY KEY,
        body TEXT NOT NULL
      );
  `,
}

/** A deployed core has no host watches or local change journal. */
export const POSTGRES_MIGRATIONS: readonly Migration[] = [
  { version: 1, up: DOCUMENT_TABLES + deliveryTables(" rowid BIGINT GENERATED ALWAYS AS IDENTITY,") },
  DELIVERY_DECISIONS,
]

/** The version each document kind's body carries; a newer one than this is refused. */
export const DOCUMENT_KIND_VERSIONS: Readonly<Record<string, number>> = Object.fromEntries(
  DOCUMENT_KINDS.map((kind) => [kind, 1]),
)

/**
 * The core's tables (§12). `surface_body` holds a surface version's bytes once,
 * by hash (§6); the rest are the watcher's memory of §4 that has no document
 * kind: the mark a watch started at, the files a watch remembers, the running
 * card, and the change records a reopened window replays. A room's watch list
 * is a `room-watch` document, so no table holds it.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up: `
      ${DOCUMENT_TABLES}
      CREATE TABLE IF NOT EXISTS room_watch (
        room_id TEXT PRIMARY KEY,
        paths TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS watch_file (
        room_id TEXT NOT NULL,
        path TEXT NOT NULL,
        hash TEXT NOT NULL,
        size INTEGER NOT NULL,
        content TEXT,
        PRIMARY KEY (room_id, path)
      );
      CREATE TABLE IF NOT EXISTS watch_card (
        room_id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL,
        path TEXT NOT NULL,
        at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 2,
    up: `
      CREATE TABLE room_watch_next (
        room_id TEXT PRIMARY KEY,
        at INTEGER NOT NULL
      );
      INSERT INTO room_watch_next (room_id, at) SELECT room_id, at FROM room_watch;
      DROP TABLE room_watch;
      ALTER TABLE room_watch_next RENAME TO room_watch;
    `,
  },
  {
    version: 3,
    up: `
      -- The version row is the contract's SCHEMA_VERSION, which this build cannot
      -- raise, so every start replays these steps: each one is idempotent (§12).
      CREATE TABLE IF NOT EXISTS reaction (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        change_id TEXT,
        duck_id TEXT NOT NULL,
        why TEXT NOT NULL,
        queue TEXT NOT NULL,
        hook TEXT NOT NULL,
        status TEXT NOT NULL,
        tokens INTEGER NOT NULL,
        cost_usd REAL NOT NULL,
        timings TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS reaction_room_at ON reaction (room_id, at);
      CREATE INDEX IF NOT EXISTS reaction_at ON reaction (at);
    `,
  },
  {
    version: 4,
    up: `
      -- The catch-up buffer: one row per settled change, so a window that reopens
      -- can hand a duck the changes it missed as one turn (§4).
      CREATE TABLE IF NOT EXISTS watch_change (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        path TEXT NOT NULL,
        hash TEXT NOT NULL,
        diff TEXT,
        deleted INTEGER,
        too_large INTEGER,
        at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS watch_change_room_at ON watch_change (room_id, at);
    `,
  },
  {
    version: 5,
    up: `
      -- One row per event handed to one duck, written before its turn (§4, §8). It took the
      -- reaction record's place: the same row now also says what is still to do.
      DROP TABLE IF EXISTS reaction;
      ${deliveryTables("")}
    `,
  },
  DELIVERY_DECISIONS,
]

/** The file was written by a build that knows more than this one (§12). */
export class SchemaVersionError extends Error {
  readonly found: number
  readonly supported: number

  constructor(found: number, supported: number) {
    super(
      `this database is at schema ${found}; this build reads ${supported}. Start the newer build.`,
    )
    this.name = "SchemaVersionError"
    this.found = found
    this.supported = supported
  }
}

/** A document body was written by a build that knows a newer shape (§12). */
export class DocumentKindError extends Error {
  constructor(kind: string, found: number, supported: number) {
    super(`documents of kind "${kind}" are version ${found}; this build reads ${supported}`)
    this.name = "DocumentKindError"
  }
}

export interface MigrationOptions {
  host: HostDatabase
  /** The database file, when there is one; without it no copy is taken. */
  file?: string
  log: Logger
  migrations?: readonly Migration[]
  /** How many copies beside the file survive a migration; three by default. */
  keepBackups?: number
}

export interface MigrationResult {
  from: number
  to: number
  /** The copy taken before the steps ran, when one was. */
  backup?: string
}

export async function migrate(options: MigrationOptions): Promise<MigrationResult> {
  const steps = [...(options.migrations ?? MIGRATIONS)].sort((a, b) => a.version - b.version)
  const target = SCHEMA_VERSION
  // A SQLite backup must run outside the transaction. A server has no
  // database file and never issues SQLite catalog queries or VACUUM INTO.
  const { file, host } = options
  let backup: string | undefined
  if (file !== undefined && await tablesExist(host)) {
    const from = await tableExists(host, VERSION_TABLE) ? await readVersion(host) : 0
    if (from > target) throw new SchemaVersionError(from, target)
    if (steps.some(step => step.version > from)) {
      backup = await writeBackup(host, file, options.keepBackups ?? DEFAULT_KEEP_BACKUPS)
      options.log.info("migrations", "copied the database before migrating", { file: backup })
    }
  }

  const { from, applied } = await host.transaction(async (tx) => {
    await tx.exec(
      `CREATE TABLE IF NOT EXISTS ${VERSION_TABLE} (version INTEGER NOT NULL CHECK (version >= 0))`,
    )
    const from = await readVersion(tx)
    if (from > target) throw new SchemaVersionError(from, target)
    const pending = steps.filter(step => step.version > from)
    if (from < target && pending.every(step => step.version !== target)) {
      throw new Error(`no migration brings this database from ${from} to ${target}`)
    }
    // Every step consumes the schema produced by its predecessor.
    for (const step of pending) await tx.exec(step.up)
    await tx.run(`DELETE FROM ${VERSION_TABLE}`)
    await tx.run(`INSERT INTO ${VERSION_TABLE} (version) VALUES (?)`, target)
    await assertDocumentKinds(tx, DOCUMENT_KIND_VERSIONS)
    return { from, applied: pending.length }
  })

  if (applied) options.log.info("migrations", "schema moved", { from, to: target, steps: applied })
  return { from, to: target, ...(backup === undefined ? {} : { backup }) }
}

/**
 * Refuses a file whose document kinds are newer than this build, and records
 * the versions this build writes (§12).
 */
export async function assertDocumentKinds(
  tx: HostExecutor,
  versions: Readonly<Record<string, number>>,
): Promise<void> {
  const entries = Object.entries(versions)
  if (!entries.length) return
  const rows = await tx.all<{ kind: string; version: number }>("SELECT kind, version FROM document_kinds")
  const current = new Map(rows.map(row => [row.kind, row.version]))
  const updates = entries.filter(([kind, version]) => {
    const stored = current.get(kind)
    if (stored !== undefined && stored > version) throw new DocumentKindError(kind, stored, version)
    return stored !== version
  })
  if (updates.length) {
    await tx.run(
      `INSERT INTO document_kinds (kind, version) VALUES ${updates.map(() => "(?, ?)").join(", ")}
       ON CONFLICT(kind) DO UPDATE SET version = excluded.version`,
      ...updates.flat(),
    )
  }
}

async function readVersion(host: HostExecutor): Promise<number> {
  const rows = await host.all<{ version: number }>(`SELECT version FROM ${VERSION_TABLE}`)
  const row = rows.at(-1)
  if (row === undefined) return 0
  return SchemaVersionRowSchema.parse(row).version
}

async function tablesExist(host: HostExecutor): Promise<boolean> {
  const row = await host.get<{ tables: number }>(
    "SELECT count(*) AS tables FROM sqlite_master WHERE type = 'table'",
  )
  return (row?.tables ?? 0) > 0
}

async function tableExists(host: HostExecutor, name: string): Promise<boolean> {
  const row = await host.get<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    name,
  )
  return row !== undefined
}

/** `VACUUM INTO` copies the live file; it runs outside the transaction it protects. */
async function writeBackup(host: HostDatabase, file: string, keep: number): Promise<string> {
  const target = nextBackupFile(file)
  await host.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`)
  pruneBackups(file, keep)
  return target
}

/** The next free copy name beside the database. */
function nextBackupFile(file: string): string {
  const prefix = `${basename(file)}.bak-`
  const dir = dirname(file)
  const taken = new Set(readdirSync(dir).filter((name) => name.startsWith(prefix)))
  let counter = 1
  while (taken.has(`${prefix}${counter}`)) counter += 1
  return join(dir, `${prefix}${counter}`)
}

/** Drops all but the newest `keep` copies beside the database. */
export function pruneBackups(file: string, keep: number = DEFAULT_KEEP_BACKUPS): string[] {
  const prefix = `${basename(file)}.bak-`
  const dir = dirname(file)
  const copies = readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length)))
    .sort((a, b) => Number(b.slice(prefix.length)) - Number(a.slice(prefix.length)))
  const dropped = copies.slice(Math.max(0, keep))
  for (const name of dropped) unlinkSync(join(dir, name))
  return dropped
}

/** True when the file exists on disk; a memory host has none. */
export function hasFile(file: string | undefined): file is string {
  return file !== undefined && existsSync(file)
}

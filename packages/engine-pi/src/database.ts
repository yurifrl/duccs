import type { SqliteDatabase, SqliteExecutor } from "@earendil-works/chord/sqlite"
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite"
import {
  openNodeSqliteDatabase,
  type NodeSqliteDatabase,
} from "@earendil-works/pi-durable/storage/sqlite/node"
import type { Storage } from "@earendil-works/pi-durable"

import type { EngineStorage, HostDatabase, SqlValue } from "@duck/contracts"

/** How the engine opens its tables in the one database file (§12). */
export interface EngineStorageOptions {
  /** How long one connection waits on a busy database, in ms (§12). */
  readonly busyTimeoutMs?: number
  /** Prefix for the engine's tables, so they never collide with the core's (§12). Default `pi`. */
  readonly prefix?: string
}

/** The savepoint of engine work inside the core's transaction; one name, because that work runs one at a time (§12). */
const JOINED_SAVEPOINT = "duck_joined"

/**
 * One SQLite file, opened once (§12): the core writes its own tables through `host`, and the engine's tables open on the
 * same connection, so one transaction covers a core table write and an engine commit together.
 *
 * The connection is the unit of serialization: one transaction at a time, and whatever else arrives waits for it. That
 * is the rule the engine's storage is written against — an adapter queues unrelated operations and other transactions
 * until the open one finishes — and several ducks answering at once depend on it, because their commits overlap.
 *
 * The one exception is a transaction the core opened: an engine commit that arrives while it is open joins it as a
 * savepoint, so a core table write and an engine commit land or roll back together. The engine's own writes run on a
 * session line whose async context is not the caller's, so the connection — not the call chain — has to say whose
 * transaction is open. What joins runs one at a time, and the core's transaction ends only once all of it has ended.
 */
class Connection implements HostDatabase {
  readonly #database: NodeSqliteDatabase
  /** Executor for statements already in turn: the one a transaction's callback writes through (§12). */
  readonly #inside: SqliteExecutor
  /** Who opened the transaction the connection is in: the core, the engine, or nobody (§12). */
  #owner: "host" | "engine" | undefined
  #queue: Promise<unknown> = Promise.resolve()
  /** The engine's work that joined the core's open transaction, one at a time (§12). */
  #joined: Promise<unknown> = Promise.resolve()

  constructor(database: NodeSqliteDatabase) {
    this.#database = database
    this.#inside = {
      exec: (sql) => database.exec(sql),
      run: (sql, ...params) => database.run(sql, ...params),
      get: (sql, ...params) => database.get(sql, ...params),
      all: (sql, ...params) => database.all(sql, ...params),
      runCounted: async (sql, ...params) => {
        await database.run(sql, ...params)
        const row = await database.get<{ changes: number }>("SELECT changes() AS changes")
        return row?.changes ?? 0
      },
    }
  }

  exec(sql: string): Promise<void> {
    return this.#enqueue(() => this.#database.exec(sql))
  }

  run(sql: string, ...params: SqlValue[]): Promise<void> {
    return this.#enqueue(() => this.#database.run(sql, ...params))
  }

  get<T extends object>(sql: string, ...params: SqlValue[]): Promise<T | undefined> {
    return this.#enqueue(() => this.#database.get<T>(sql, ...params))
  }

  all<T extends object>(sql: string, ...params: SqlValue[]): Promise<T[]> {
    return this.#enqueue(() => this.#database.all<T>(sql, ...params))
  }

  runCounted(sql: string, ...params: SqlValue[]): Promise<number> {
    return this.#enqueue(() => this.#inside.runCounted(sql, ...params))
  }

  /** One transaction of the core's own, behind whatever holds the connection: it never joins another (§12). */
  transaction<T>(callback: (transaction: SqliteExecutor) => Promise<T>): Promise<T> {
    return this.#enqueue(() => this.#begin("host", callback))
  }

  /**
   * One statement of the engine's tables (§12): it joins a transaction the core has open, and otherwise queues like any
   * other statement — behind the engine's own transaction too, whose body writes through the handle it was given.
   */
  engine<T>(operation: () => Promise<T>): Promise<T> {
    return this.#owner === "host" ? this.#join(operation) : this.#enqueue(operation)
  }

  /**
   * One transaction of the engine's (§12): a savepoint of the transaction the core has open, so a commit the core runs
   * inside its own transaction rolls back with it, and otherwise a transaction of its own, in turn.
   */
  engineTransaction<T>(callback: (transaction: SqliteExecutor) => Promise<T>): Promise<T> {
    return this.#owner === "host"
      ? this.#join(() => this.#savepoint(callback))
      : this.#enqueue(() => this.#begin("engine", callback))
  }

  /** The executor a transaction's callback writes through: it is already in turn (§12). */
  get inside(): SqliteExecutor {
    return this.#inside
  }

  close(): Promise<void> {
    return this.#enqueue(() => this.#database.close())
  }

  /** Run one operation in turn with the rest of the connection. */
  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(operation)
    this.#queue = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  /** Run one piece of the engine's work inside the core's open transaction, in turn with the rest that joined. */
  #join<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.#joined.then(operation)
    this.#joined = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  async #begin<T>(
    owner: "host" | "engine",
    callback: (transaction: SqliteExecutor) => Promise<T>,
  ): Promise<T> {
    await this.#database.exec("BEGIN IMMEDIATE")
    this.#owner = owner
    try {
      const value = await callback(this.#inside)
      await this.#settleJoined()
      await this.#database.exec("COMMIT")
      return value
    } catch (error) {
      await this.#settleJoined()
      await this.#undo(undefined)
      throw error
    } finally {
      this.#owner = undefined
    }
  }

  /**
   * Closes the transaction to new work and waits for what already joined (§12): from here a new engine operation queues
   * behind the transaction instead of joining it, so nothing is still inside when it commits or rolls back.
   */
  async #settleJoined(): Promise<void> {
    this.#owner = undefined
    await this.#joined
  }

  async #savepoint<T>(callback: (transaction: SqliteExecutor) => Promise<T>): Promise<T> {
    await this.#database.exec(`SAVEPOINT ${JOINED_SAVEPOINT}`)
    try {
      const value = await callback(this.#inside)
      await this.#database.exec(`RELEASE ${JOINED_SAVEPOINT}`)
      return value
    } catch (error) {
      await this.#undo(JOINED_SAVEPOINT)
      throw error
    }
  }

  /** Undo after a failed transaction body, reporting the rollback's own failure instead of the body's (§12). */
  async #undo(savepoint: string | undefined): Promise<void> {
    try {
      if (savepoint === undefined) {
        await this.#database.exec("ROLLBACK")
        return
      }
      await this.#database.exec(`ROLLBACK TO ${savepoint}`)
      await this.#database.exec(`RELEASE ${savepoint}`)
    } catch (failure) {
      const why = failure instanceof Error ? failure.message : String(failure)
      throw new AggregateError([failure], `engine: the transaction could not be rolled back (${why})`)
    }
  }
}

/**
 * The engine's tables as pi-durable opens them, over the core's connection (§12). Its `close` does nothing: the
 * connection belongs to the composition root, which closes the host.
 */
class Tables implements SqliteDatabase {
  readonly #connection: Connection
  readonly #inside: SqliteExecutor

  constructor(connection: Connection) {
    this.#connection = connection
    this.#inside = connection.inside
  }

  exec(sql: string): Promise<void> {
    return this.#connection.engine(() => this.#inside.exec(sql))
  }

  run(sql: string, ...params: SqlValue[]): Promise<void> {
    return this.#connection.engine(() => this.#inside.run(sql, ...params))
  }

  get<T extends object>(sql: string, ...params: SqlValue[]): Promise<T | undefined> {
    return this.#connection.engine(() => this.#inside.get<T>(sql, ...params))
  }

  all<T extends object>(sql: string, ...params: SqlValue[]): Promise<T[]> {
    return this.#connection.engine(() => this.#inside.all<T>(sql, ...params))
  }

  runCounted(sql: string, ...params: SqlValue[]): Promise<number> {
    return this.#connection.engine(() => this.#inside.runCounted(sql, ...params))
  }

  transaction<T>(callback: (transaction: SqliteExecutor) => Promise<T>): Promise<T> {
    return this.#connection.engineTransaction(callback)
  }

  close(): Promise<void> {
    return Promise.resolve()
  }
}

const tables = new WeakMap<EngineStorage, Storage>()

/**
 * Open the one database file and both table sets on it (§12). The handle carries the core's way in; the engine's tables
 * ride the same connection and are recovered with `tablesOf` by `createEngine`.
 */
export async function openEngineStorage(
  path: string,
  options?: EngineStorageOptions,
): Promise<EngineStorage> {
  const busyTimeoutMs = options?.busyTimeoutMs
  const database = await openNodeSqliteDatabase(
    path,
    busyTimeoutMs === undefined ? {} : { busyTimeoutMs },
  )
  const connection = new Connection(database)
  try {
    const storage = await SqliteStorage.open(new Tables(connection), {
      prefix: options?.prefix ?? "pi",
    })
    const handle: EngineStorage = { host: connection }
    tables.set(handle, storage)
    return handle
  } catch (error) {
    // The tables could not open, so nothing else will use this connection: close it before reporting (§12).
    await connection.close().catch(() => undefined)
    throw error
  }
}

/** The engine's tables of one storage handle (§12); only `createEngine` asks, and only for its own handle. */
export function tablesOf(storage: EngineStorage): Storage {
  const found = tables.get(storage)
  if (found === undefined) {
    throw new TypeError("engine: the storage was not opened by openEngineStorage")
  }
  return found
}

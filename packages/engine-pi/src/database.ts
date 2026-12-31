import type { SqliteDatabase, SqliteExecutor } from "@earendil-works/chord/sqlite"
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite"
import { openNodeSqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite/node"
import type { Storage } from "@earendil-works/pi-durable"

import type { EngineStorage, HostDatabase, HostExecutor, SqlValue } from "@duck/contracts"

/** How the engine opens its tables in the one database file (§12). */
export interface EngineStorageOptions {
  /** How long one connection waits on a busy database, in ms (§12). */
  readonly busyTimeoutMs?: number
  /** Prefix for the engine's tables, so they never collide with the core's (§12). Default `pi`. */
  readonly prefix?: string
}

type Backend<T extends HostExecutor> = T & {
  transaction<R>(write: (tx: T) => Promise<R>): Promise<R>
  close(): Promise<void>
}

function serial() {
  let tail: Promise<unknown> = Promise.resolve()
  return {
    run<R>(operation: () => Promise<R>): Promise<R> {
      const result = tail.then(operation)
      tail = result.then(() => undefined, () => undefined)
      return result
    },
    drain: () => tail,
  }
}

/**
 * Both drivers give Pi and the core one connection. Pi schedules work on its own session line, outside
 * the caller's async context. While a host transaction is open its Pi statements use the same transaction
 * handle. Its Pi commits are individual savepoints, in order. Everything else waits for the driver to
 * commit or roll back before it can start another transaction.
 */
export class Connection<T extends HostExecutor> implements HostDatabase {
  readonly #database: Backend<T>
  readonly #queue = serial()
  readonly #joined = serial()
  readonly #session = new AbortController()
  readonly invalidated = this.#session.signal
  #host?: T
  #joinedTransaction = false

  constructor(database: Backend<T>) {
    this.#database = database
  }

  exec(sql: string): Promise<void> {
    return this.#queue.run(() => this.#database.exec(sql))
  }

  run(sql: string, ...params: SqlValue[]): Promise<void> {
    return this.#queue.run(() => this.#database.run(sql, ...params))
  }

  get<R extends object>(sql: string, ...params: SqlValue[]): Promise<R | undefined> {
    return this.#queue.run(() => this.#database.get<R>(sql, ...params))
  }

  all<R extends object>(sql: string, ...params: SqlValue[]): Promise<R[]> {
    return this.#queue.run(() => this.#database.all<R>(sql, ...params))
  }

  invalidate() {
    this.#session.abort(new Error("The Pi storage session is closed. Reopen the database to continue."))
  }

  transaction<R>(callback: (tx: T) => Promise<R>): Promise<R> {
    return this.#queue.run(async () => {
      this.#joinedTransaction = false
      try {
        return await this.#database.transaction(async (tx) => {
          this.#host = tx
          try {
            return await callback(tx)
          } finally {
            this.#host = undefined
            await this.#joined.drain()
          }
        })
      } catch (error) {
        // Pi publishes a successful savepoint into its cache before the outer transaction
        // can roll back. That session must never serve or write its uncommitted state again.
        if (this.#joinedTransaction) this.invalidate()
        throw error
      }
    })
  }

  engine<R>(operation: (tx: T) => Promise<R>): Promise<R> {
    const tx = this.#host
    return (tx ? this.#joined : this.#queue).run(() => {
      this.invalidated.throwIfAborted()
      return operation(tx ?? this.#database)
    })
  }

  engineTransaction<R>(operation: (tx: T) => Promise<R>): Promise<R> {
    const tx = this.#host
    return (tx ? this.#joined : this.#queue).run(async () => {
      this.invalidated.throwIfAborted()
      if (!tx) return this.#database.transaction(operation)
      await tx.exec("SAVEPOINT duck_joined")
      try {
        const result = await operation(tx)
        await tx.exec("RELEASE SAVEPOINT duck_joined")
        this.#joinedTransaction = true
        return result
      } catch (error) {
        try {
          await tx.exec("ROLLBACK TO SAVEPOINT duck_joined")
          await tx.exec("RELEASE SAVEPOINT duck_joined")
        } catch (failure) {
          throw new AggregateError([error, failure], "engine: the savepoint could not be rolled back")
        }
        throw error
      }
    })
  }

  close(): Promise<void> {
    return this.#queue.run(() => {
      this.invalidate()
      return this.#database.close()
    })
  }
}

/**
 * The engine's tables as pi-durable opens them, over the core's connection (§12). Its `close` does nothing: the
 * connection belongs to the composition root, which closes the host.
 */
class Tables implements SqliteDatabase {
  readonly #connection: Connection<SqliteExecutor>

  constructor(connection: Connection<SqliteExecutor>) {
    this.#connection = connection
  }

  exec(sql: string): Promise<void> {
    return this.#connection.engine((tx) => tx.exec(sql))
  }

  run(sql: string, ...params: SqlValue[]): Promise<void> {
    return this.#connection.engine((tx) => tx.run(sql, ...params))
  }

  get<T extends object>(sql: string, ...params: SqlValue[]): Promise<T | undefined> {
    return this.#connection.engine((tx) => tx.get<T>(sql, ...params))
  }

  all<T extends object>(sql: string, ...params: SqlValue[]): Promise<T[]> {
    return this.#connection.engine((tx) => tx.all<T>(sql, ...params))
  }

  runCounted(sql: string, ...params: SqlValue[]): Promise<number> {
    return this.#connection.engine((tx) => tx.runCounted(sql, ...params))
  }

  transaction<T>(callback: (transaction: SqliteExecutor) => Promise<T>): Promise<T> {
    return this.#connection.engineTransaction(callback)
  }

  close(): Promise<void> {
    return Promise.resolve()
  }
}

export interface EngineTables {
  readonly storage: Storage
  readonly invalidated?: AbortSignal
}

const tables = new WeakMap<EngineStorage, EngineTables>()

/** Only this package sees Pi's tables. The rest of the application holds the shared host port. */
export function storageHandle<T extends HostExecutor>(host: Connection<T>, storage: Storage): EngineStorage {
  const handle: EngineStorage = { host }
  tables.set(handle, { storage, invalidated: host.invalidated })
  return handle
}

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
  const connection = new Connection<SqliteExecutor>(database)
  try {
    const storage = await SqliteStorage.open(new Tables(connection), {
      prefix: options?.prefix ?? "pi",
    })
    return storageHandle(connection, storage)
  } catch (error) {
    // The tables could not open, so nothing else will use this connection: close it before reporting (§12).
    await connection.close().catch(() => undefined)
    throw error
  }
}

/** The engine's tables of one storage handle (§12); only `createEngine` asks, and only for its own handle. */
export function tablesOf(storage: EngineStorage): EngineTables {
  const found = tables.get(storage)
  if (found === undefined) {
    throw new TypeError("engine: the storage was not opened by this engine adapter")
  }
  return found
}

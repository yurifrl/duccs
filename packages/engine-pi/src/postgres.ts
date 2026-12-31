import { SQL, type ReservedSQL } from "bun"

import type { EngineStorage, HostExecutor, SqlValue } from "@duck/contracts"

import { Connection, storageHandle } from "./database"
import { postgresRecords } from "./postgres-records"

/** Translate the host port's positional markers without interpreting SQL or interpolating any values. */
function bindings(sql: string, count: number): string {
  if (!count) return sql
  let parameter = 0
  let result = ""
  let start = 0
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]
    if (ch === "'" || ch === '"') {
      while (++i < sql.length) {
        if (sql[i] !== ch) continue
        if (sql[i + 1] !== ch) break
        i++
      }
    } else if (sql.startsWith("--", i)) {
      while (i < sql.length && sql[i] !== "\n") i++
    } else if (sql.startsWith("/*", i)) {
      const end = sql.indexOf("*/", i + 2)
      if (end < 0) throw new Error("Unterminated SQL comment")
      i = end + 1
    } else if (ch === "?") {
      result += sql.slice(start, i) + "$" + ++parameter
      start = i + 1
    }
  }
  if (count !== parameter) throw new Error("SQL binding count does not match the statement")
  return result + sql.slice(start)
}

/** Keep PostgreSQL int8 timestamps, counts and Pi IDs numeric without rounding larger values. */
function normalize(row: object) {
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === "bigint" && Number.isSafeInteger(Number(value))) {
      Reflect.set(row, key, Number(value))
    }
  }
}

function executor(sql: SQL): HostExecutor {
  async function all<T extends object>(statement: string, ...values: SqlValue[]): Promise<T[]> {
    const rows = await sql.unsafe<T[]>(bindings(statement, values.length), values)
    for (const row of rows) normalize(row)
    return Array.from(rows)
  }

  return {
    async exec(statement) {
      await sql.unsafe(statement).simple()
    },
    async run(statement, ...values) {
      await sql.unsafe(bindings(statement, values.length), values)
    },
    async get<T extends object>(statement: string, ...values: SqlValue[]) {
      return (await all<T>(statement, ...values))[0]
    },
    all,
  }
}

/** Validate before creating a Bun SQL client, including in PostgreSQL integration tests. */
export function postgresAddress(url: string): URL {
  const address = URL.canParse(url) ? new URL(url) : undefined
  if (!address?.hostname || !["postgres:", "postgresql:"].includes(address.protocol)) {
    throw new TypeError("Expected a PostgreSQL connection URL")
  }
  return address
}

/**
 * One session owns the database for its lifetime, just as a local core holds a file lock.
 * All statements use the reserved client. Losing it must never let the pool reconnect and
 * resume writing without the advisory lock or with stale allocator state.
 */
export async function openPostgresStorage(url: string): Promise<EngineStorage> {
  const address = postgresAddress(url)
  let connection: Connection<HostExecutor> | undefined
  const pool = new SQL({
    adapter: "postgres", url: address.href, max: 1, idleTimeout: 0, maxLifetime: 0, bigint: true,
    onclose: () => connection?.invalidate(),
  })
  let reserved: ReservedSQL | undefined
  async function close() {
    try {
      await reserved?.release()
    } finally {
      await pool.close()
    }
  }

  try {
    const client = await pool.reserve()
    reserved = client
    const [lock] = await client`SELECT pg_try_advisory_lock(1146442563, 1) AS acquired`
    if (!lock?.acquired) throw new Error("Another DUCCS core already owns this PostgreSQL database")
    connection = new Connection<HostExecutor>({
      ...executor(client),
      async transaction<R>(write: (tx: HostExecutor) => Promise<R>) {
        const result = await client.begin(async (tx) => ({ value: await write(executor(tx)) }))
        return result.value
      },
      close,
    })
    const storage = await postgresRecords(connection)
    return storageHandle(connection, storage)
  } catch (error) {
    await close()
    throw error
  }
}

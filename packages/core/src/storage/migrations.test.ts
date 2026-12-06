import { existsSync } from "node:fs"
import { join } from "node:path"

import { SCHEMA_VERSION, type HostDatabase } from "@duck/contracts"
import { afterEach, describe, expect, test } from "bun:test"

import { quietLogger, tempProject, testHost, type TempProject } from "../testing"
import { type Migration, SchemaVersionError, migrate } from "./migrations"

const folders: TempProject[] = []
const hosts: HostDatabase[] = []

afterEach(() => {
  for (const host of hosts) void host.close()
  hosts.length = 0
  folders.pop()?.done()
})

function memoryHost(): HostDatabase {
  const host = testHost()
  hosts.push(host)
  return host
}

function project(): TempProject {
  const folder = tempProject()
  folders.push(folder)
  return folder
}

async function tables(host: HostDatabase): Promise<string[]> {
  const rows = await host.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  )
  return rows.map((row) => row.name)
}

async function version(host: HostDatabase): Promise<number | undefined> {
  if (!(await tables(host)).includes("schema_version")) return undefined
  const rows = await host.all<{ version: number }>("SELECT version FROM schema_version")
  return rows.at(-1)?.version
}

describe("migrate", () => {
  test("applies every step in one transaction and records the version", async () => {
    const host = memoryHost()
    const result = await migrate({ host, log: quietLogger() })

    expect(result).toEqual({ from: 0, to: SCHEMA_VERSION })
    expect(await version(host)).toBe(SCHEMA_VERSION)
    expect(await tables(host)).toContain("document_kinds")
    expect(await tables(host)).toContain("room_watch")
  })

  test("a step that throws leaves the database as it was", async () => {
    const host = memoryHost()
    await host.exec("CREATE TABLE keep (id INTEGER PRIMARY KEY)")
    const steps: Migration[] = [
      { version: 1, up: "CREATE TABLE first (id INTEGER PRIMARY KEY); THIS IS NOT SQL" },
    ]

    await expect(migrate({ host, log: quietLogger(), migrations: steps })).rejects.toThrow()
    // The whole transaction rolled back: no step's table, and no version row.
    expect(await tables(host)).toEqual(["keep"])
    expect(await version(host)).toBeUndefined()
  })

  test("refuses a file a newer build wrote", async () => {
    const host = memoryHost()
    await migrate({ host, log: quietLogger() })
    await host.run("DELETE FROM schema_version")
    await host.run("INSERT INTO schema_version (version) VALUES (?)", SCHEMA_VERSION + 1)

    await expect(migrate({ host, log: quietLogger() })).rejects.toThrow(SchemaVersionError)
    expect(await version(host)).toBe(SCHEMA_VERSION + 1)
  })

  test("writes a copy beside the file before a step runs", async () => {
    const folder = project()
    const file = join(folder.root, "duck.db")
    const host = testHost(file)
    hosts.push(host)
    // A file with tables but no version row: the migration has work to do.
    await host.exec("CREATE TABLE existing (id INTEGER PRIMARY KEY)")

    const result = await migrate({ host, log: quietLogger(), file })

    expect(result.from).toBe(0)
    expect(result.backup).toBe(`${file}.bak-1`)
    expect(existsSync(`${file}.bak-1`)).toBe(true)
    expect(await tables(host)).toContain("document_kinds")
  })
})

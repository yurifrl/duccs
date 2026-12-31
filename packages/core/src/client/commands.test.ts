import { expect, test } from "bun:test"
import { z } from "zod"
import { MAX_OPERATION_RESULT_BYTES, operations, type OperationDefinition } from "@duck/contracts"
import { createCommandTable } from "./commands"

test("invalid, denied and cancelled requests never run, and malformed replies fail closed", async () => {
  const registry = createCommandTable()
  const definition: OperationDefinition = operations["duck.versions"]
  let calls = 0
  const id = "example.read"
  const release = registry.define(id, definition, () => {
    calls++
    return { versions: ["private value"] }
  })
  expect(() => registry.define(id, definition, () => ({ versions: [] }))).toThrow("Duplicate")
  const client = registry.direct("cli")
  const input = { duckId: "test" }
  expect((await client.invoke(id, {})).ok).toBe(false)
  expect((await client.invoke(id, input, AbortSignal.abort())).ok).toBe(false)
  expect(calls).toBe(0)
  const reply = await client.invoke(id, input)
  expect(calls).toBe(1)
  expect(reply).toMatchObject({ ok: false, error: { code: "failed" } })
  expect(JSON.stringify(reply)).not.toContain("private value")
  release()
  const releaseWrite = registry.define(id, { ...definition, effect: "write" }, () => {
    calls++
    return { versions: [] }
  })
  // A write is offered to MCP as it is to the command line; one that leaves MCP out is not.
  expect(registry.describe("mcp")).toHaveLength(1)
  expect(registry.describe("cli")).toHaveLength(1)
  expect((await registry.direct("mcp").invoke(id, input)).ok).toBe(true)
  expect(calls).toBe(2)
  releaseWrite()
  registry.define(id, { ...definition, effect: "write", expose: ["cli"] }, () => {
    calls++
    return { versions: [] }
  })
  expect(registry.describe("mcp")).toEqual([])
  expect((await registry.direct("mcp").invoke(id, input)).ok).toBe(false)
  expect(calls).toBe(2)
})

test("terminal projections protect both typed replies and operation envelopes", async () => {
  const table = createCommandTable()
  const client = { surface: "tui" as const, send() {}, async snapshot() {} }
  const provider = {
    id: "demo", name: "Demo", driver: "agent", models: [{ id: "small", name: "Small" }],
    status: { state: "connected" as const, line: "private status" },
    usage: "private usage", key: { saved: true, source: "private source" },
    configSchema: { default: "private default" }, version: { version: "1", installedBy: "private owner" },
  }
  table.on("providers.list", () => ({ providers: [provider], sources: [], keyStoreAvailable: true }))
  table.on("skill.list", () => ({ skills: [{ name: "demo", description: "example", path: "private folder",
    source: { git: "private url", ref: "v1" }, installedAt: 1 }] }))
  table.on("market.list", () => ({ entries: [{
    id: "demo", kind: "skill", name: "Demo", description: "example", tagline: "", license: "", tags: [],
    tier: "community", author: "", source: { git: "private url", path: "private path", ref: "v1" },
  }] }))
  for (const id of ["providers.list", "skill.list", "market.list"]) {
    const [typed, envelope, cli] = await Promise.all([
      table.handle(id, {}, client), table.invoke(id, {}, client), table.direct("cli").invoke(id, {}),
    ])
    expect(typed.handled).toBe(true)
    expect(envelope).toEqual({ ok: true, payload: typed.payload })
    expect(JSON.stringify(typed.payload)).not.toContain("private")
    expect(JSON.stringify(cli)).toContain("private")
  }
  table.define("thirdparty.read", operations["duck.versions"], () => ({ versions: [1] }))
  expect(await table.invoke("thirdparty.read", { duckId: "demo" }, client)).toMatchObject({
    ok: false, error: { code: "refused" },
  })
})

test("non-JSON and oversized results stay inside the dispatcher", async () => {
  const registry = createCommandTable()
  const definition = { ...operations["room.list"], output: z.unknown() }
  registry.define("sample.bigint", definition, () => 1n)
  registry.define("sample.large", definition, () => "é".repeat(MAX_OPERATION_RESULT_BYTES / 2))
  const client = registry.direct("cli")
  expect(await client.invoke("sample.bigint", {})).toMatchObject({
    ok: false,
    error: { code: "failed" },
  })
  expect(await client.invoke("sample.large", {})).toMatchObject({
    ok: false,
    error: { code: "too_large" },
  })
  client.close()
})

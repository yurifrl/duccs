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

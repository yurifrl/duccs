import { describe, expect, test } from "bun:test"

import {
  DOCUMENT_KINDS,
  DocumentEnvelopeSchema,
  DocumentWriteSchema,
  SchemaVersionRowSchema,
} from "../src/documents"

describe("DocumentEnvelopeSchema", () => {
  test("an envelope names its kind, id, version and body (§12)", () => {
    const envelope = DocumentEnvelopeSchema.parse({
      kind: "duck-spec",
      id: "grace",
      version: 2,
      body: { id: "grace" },
    })
    expect(envelope.kind).toBe("duck-spec")
    expect(envelope.version).toBe(2)
  })

  test("a body of an unknown shape still travels; the kind's schema validates it (§12)", () => {
    const envelope = DocumentEnvelopeSchema.parse({
      kind: "settings",
      id: "app",
      version: 0,
      body: null,
    })
    expect(envelope.body).toBeNull()
  })

  test("rejects a kind this build does not know (§12)", () => {
    expect(() =>
      DocumentEnvelopeSchema.parse({ kind: "room-log-bloom", id: "x", version: 0, body: {} }),
    ).toThrow()
  })
})

describe("DocumentWriteSchema", () => {
  test("a write is an envelope without a version, the engine assigns it (§12)", () => {
    expect(DocumentWriteSchema.parse({ kind: "room", id: "r1", body: { name: "r" } }).kind).toBe(
      "room",
    )
    expect(() => DocumentWriteSchema.parse({ kind: "room", id: "r1", version: 1, body: {} })).toThrow()
  })
})

describe("DOCUMENT_KINDS", () => {
  test("every kind §12 names is present (§12)", () => {
    expect([...DOCUMENT_KINDS]).toContain("room-log-segment")
    expect([...DOCUMENT_KINDS]).toContain("duck-budget")
    expect([...DOCUMENT_KINDS]).toContain("room-watch")
    expect(new Set(DOCUMENT_KINDS).size).toBe(DOCUMENT_KINDS.length)
  })
})

describe("SchemaVersionRowSchema", () => {
  test("a negative stored version is refused (§12)", () => {
    expect(() => SchemaVersionRowSchema.parse({ version: -1 })).toThrow()
  })
})

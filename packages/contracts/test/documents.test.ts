import { describe, expect, test } from "bun:test"

import {
  CLIENT_DOCUMENT_KINDS,
  DOCUMENT_BODY_SCHEMAS,
  DOCUMENT_KINDS,
  DocumentEnvelopeSchema,
  DocumentWriteSchema,
  documentBodySchema,
  isClientDocument,
  libraryFile,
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
    expect(() =>
      DocumentWriteSchema.parse({ kind: "room", id: "r1", version: 1, body: {} }),
    ).toThrow()
  })
})

describe("DOCUMENT_KINDS", () => {
  test("database text is private even when no room filter applies", () => {
    expect(DOCUMENT_KINDS).toContain("library-content")
    expect(CLIENT_DOCUMENT_KINDS).toContain("library-file")
    expect(CLIENT_DOCUMENT_KINDS).not.toContain("library-content")
    expect(isClientDocument({ kind: "library-content" })).toBe(false)
    expect(isClientDocument({ kind: "library-file" })).toBe(true)
    const body = { id: crypto.randomUUID(), name: "echo.c", roomIds: [] }
    const doc = { id: body.id, kind: "library-file" as const, body, version: 3 }
    expect(libraryFile(doc)).toEqual({ ...body, version: 3 })
    expect(() => libraryFile({ ...doc, id: crypto.randomUUID() })).toThrow()
    expect(() => libraryFile({ ...doc, body: { ...body, text: "private" } })).toThrow()
  })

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

describe("DOCUMENT_BODY_SCHEMAS", () => {
  test("every kind has a body schema, so no kind travels unshaped (§12)", () => {
    for (const kind of DOCUMENT_KINDS) expect(documentBodySchema(kind)).toBeDefined()
    expect(Object.keys(DOCUMENT_BODY_SCHEMAS).sort()).toEqual([...DOCUMENT_KINDS].sort())
  })

  test("a log segment and its index match what the core writes (§6, §12)", () => {
    const messages = [
      { id: "m1", roomId: "r1", author: "you", at: 1, parts: [{ type: "text", text: "hi" }] },
    ]
    const segment = documentBodySchema("room-log-segment").parse({
      roomId: "r1",
      index: 0,
      messages,
    })
    expect(segment.messages).toHaveLength(1)

    const index = documentBodySchema("room-log-index").parse({
      roomId: "r1",
      segments: [{ index: 0, count: 1, bytes: 42 }],
    })
    expect(index.segments[0].count).toBe(1)
  })

  test("a body of the wrong shape is refused by its kind's schema (§12)", () => {
    expect(() =>
      documentBodySchema("room-log-index").parse({ roomId: "r1", segments: [{ index: "0" }] }),
    ).toThrow()
    expect(() => documentBodySchema("room-watch").parse({ roomId: "r1" })).toThrow()
  })
})

import { describe, expect, test } from "bun:test"

import {
  type CommitUnit,
  EngineEntrySchema,
  type EngineReader,
  type EngineStorage,
  type HostDatabase,
  type HostExecutor,
  type ParkedCall,
  partsOf,
  type WaitRef,
} from "../src/engine"

describe("CommitUnit", () => {
  test("a transcript entry, document writes and the submission answer commit together (§5, §12)", () => {
    const unit: CommitUnit = {
      conversation: "conv-1",
      entry: { kind: "tool-result", callId: "call-1", content: "ok" },
      documents: [{ kind: "surface", id: "surf-1", body: { segments: [] } }],
      admitted: { conversation: "conv-1", input: { text: "look at src/a.ts", pictures: [] }, ref: "sub-1" },
    }
    expect(unit.documents).toHaveLength(1)
    expect(unit.admitted?.ref).toBe("sub-1")
  })
})

describe("WaitRef", () => {
  test("carries the task and the one-use key, so a signal needs nothing else (§5)", () => {
    const ref: WaitRef = { taskId: "task-1", key: "ask:grace:1" }
    expect(`${ref.taskId}/${ref.key}`).toBe("task-1/ask:grace:1")
  })
})

describe("ParkedCall", () => {
  test("a parked call names its conversation, its wait ref and its crash rule (§5)", () => {
    const call: ParkedCall = {
      conversationId: "conv-1",
      wait: { taskId: "task-1", key: "ask:grace:1" },
      callId: "call-1",
      name: "ask",
      args: { question: "ship it?" },
      afterCrash: "interrupt",
    }
    expect(call.wait.taskId).toBe("task-1")
  })
})

describe("EngineReader", () => {
  test("a reader hands back transcripts, live state, parked calls and documents (§5, §12)", async () => {
    const reader: EngineReader = {
      entries: async () => [{ id: "e1", kind: "assistant", content: "hi" }],
      live: async () => ({ text: "", calls: [], running: false }),
      diagnostics: async () => ({ running: false, nestedCalls: 0, compactions: 0 }),
      pending: async () => [],
      idle: async () => {},
      document: async (kind, id) => ({ kind, id, version: 1, body: {} }),
      documents: async () => ({ items: [] }),
    }
    expect((await reader.entries("conv-1")).map((entry) => entry.id)).toEqual(["e1"])
    expect((await reader.document("room", "room-1"))?.version).toBe(1)
    expect(await reader.documents("room")).toEqual({ items: [] })
  })
})

describe("EngineStorage", () => {
  test("the core reaches the shared file through `host` (§12)", async () => {
    const statements: string[] = []
    const host: HostDatabase = {
      exec: async (sql) => {
        statements.push(sql)
      },
      run: async () => {},
      get: async <T extends object>() => undefined as T | undefined,
      all: async <T extends object>() => [] as T[],
      transaction: async <T>(callback: (transaction: HostExecutor) => Promise<T>) => callback(host),
      close: async () => {},
    }
    const storage: EngineStorage = { host }
    await storage.host.exec("PRAGMA foreign_keys = ON")
    expect(statements).toEqual(["PRAGMA foreign_keys = ON"])
  })
})

describe("partsOf", () => {
  test("a turn's parts are its recorded parts, and its text when it wrote none (§5, §6)", () => {
    const block = {
      type: "data-summary" as const,
      data: { title: "hot path", items: ["the loop is quadratic"] },
    }
    const parts = partsOf([
      { id: "e1", kind: "assistant", content: "the loop is quadratic" },
      { id: "e2", kind: "message", content: "", part: block },
      { id: "e3", kind: "message", content: "", part: { type: "nonsense" } },
    ])
    expect(parts).toEqual([{ type: "text", text: "the loop is quadratic" }, block])
  })

  test("`after` is exclusive, so a second turn never re-reads the first one's last entry (§5)", () => {
    const entries = [
      { id: "t1-a", kind: "assistant" as const, content: "first turn" },
      { id: "t1-b", kind: "message" as const, content: "", part: { type: "text", text: "tail" } },
      { id: "t2-a", kind: "assistant" as const, content: "second turn" },
    ]
    expect(partsOf(entries, { after: "t1-b" })).toEqual([{ type: "text", text: "second turn" }])
    expect(partsOf(entries, { after: "t1-a" })).toHaveLength(2)
    // A cursor the reader no longer holds matches nothing, so every entry given is new.
    expect(partsOf(entries, { after: "t0-z" })).toHaveLength(3)
    expect(partsOf(entries)).toHaveLength(3)
  })
})

describe("EngineEntrySchema", () => {
  test("a transcript record is a tool result or a message (§5)", () => {
    expect(EngineEntrySchema.parse({ kind: "message", content: "hi" }).kind).toBe("message")
    expect(() => EngineEntrySchema.parse({ kind: "note", content: "hi" })).toThrow()
  })
})

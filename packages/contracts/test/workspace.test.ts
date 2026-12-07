import { describe, expect, test } from "bun:test"

import {
  MAX_EDIT_FILE_BYTES,
  MAX_TOOL_LIST_ENTRIES,
  MAX_TOOL_OUTPUT_BYTES,
  MAX_TOOL_TIMEOUT_MS,
} from "../src/limits"
import {
  FileReadReplySchema,
  FileWriteReplySchema,
  ToolBashArgsSchema,
  ToolBashResultSchema,
  ToolEditArgsSchema,
  ToolEditResultSchema,
  ToolListResultSchema,
  ToolReadResultSchema,
  ToolSearchArgsSchema,
  ToolSearchResultSchema,
  ToolWriteResultSchema,
  WORKSPACE_TOOLS,
} from "../src/workspace"

describe("workspace tools", () => {
  test("the six tools §7 names are the whole set (§7)", () => {
    expect([...WORKSPACE_TOOLS]).toEqual(["read", "write", "edit", "list", "search", "bash"])
  })

  test("a shell timeout is bounded by the named ceiling, so a call cannot run forever (§7)", () => {
    expect(ToolBashArgsSchema.parse({ command: "ls" }).timeoutMs).toBeUndefined()
    expect(
      ToolBashArgsSchema.parse({ command: "ls", timeoutMs: MAX_TOOL_TIMEOUT_MS }).timeoutMs,
    ).toBe(MAX_TOOL_TIMEOUT_MS)
    expect(() =>
      ToolBashArgsSchema.parse({ command: "ls", timeoutMs: MAX_TOOL_TIMEOUT_MS + 1 }),
    ).toThrow()
    expect(() => ToolBashArgsSchema.parse({ command: "" })).toThrow()
  })

  test("an edit needs text to find, and says whether it replaces every occurrence (§7)", () => {
    expect(
      ToolEditArgsSchema.parse({ path: "a.ts", oldText: "a", newText: "b" }).replaceAll,
    ).toBeUndefined()
    expect(() => ToolEditArgsSchema.parse({ path: "a.ts", oldText: "", newText: "b" })).toThrow()
    expect(
      ToolEditArgsSchema.parse({ path: "a.ts", oldText: "a", newText: "b", replaceAll: true })
        .replaceAll,
    ).toBe(true)
  })

  test("a search may be a regular expression and case-blind, and may name a folder and a glob (§7)", () => {
    const args = ToolSearchArgsSchema.parse({
      query: "TODO",
      regex: true,
      ignoreCase: true,
      path: "src",
    })
    expect(args.regex).toBe(true)
    expect(args.path).toBe("src")
    expect(() => ToolSearchArgsSchema.parse({ query: "" })).toThrow()
  })
})

describe("workspace results", () => {
  test("a shell result carries its exit code, both streams and whether either was cut (§7)", () => {
    const result = ToolBashResultSchema.parse({
      exitCode: 1,
      stdout: "",
      stderr: "no such file",
      truncated: false,
    })
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toBe("no such file")
  })

  test("a read and a write say what they did, and a read says whether the file was cut (§7)", () => {
    expect(
      ToolReadResultSchema.parse({ path: "a.ts", text: "hi", truncated: true }).truncated,
    ).toBe(true)
    expect(ToolWriteResultSchema.parse({ path: "a.ts", bytes: 2 }).bytes).toBe(2)
    expect(ToolEditResultSchema.parse({ path: "a.ts", replaced: 2, bytes: 10 }).replaced).toBe(2)
  })

  test("a listing and a search are capped at the named ceiling, and say so when they were (§7)", () => {
    const many = Array.from({ length: MAX_TOOL_LIST_ENTRIES + 1 }, (_unused, index) => ({
      path: `f${index}.ts`,
      kind: "file" as const,
    }))
    expect(
      ToolListResultSchema.parse({
        entries: many.slice(0, MAX_TOOL_LIST_ENTRIES),
        truncated: true,
      }),
    ).toBeDefined()
    expect(() => ToolListResultSchema.parse({ entries: many, truncated: false })).toThrow()
    expect(
      ToolSearchResultSchema.parse({
        matches: [{ path: "a.ts", line: 2, text: "TODO" }],
        truncated: false,
      }).matches[0]?.line,
    ).toBe(2)
  })
})

describe("the editor's file commands", () => {
  test("file.read answers the text and whether it was cut at the edit ceiling (§10)", () => {
    const reply = FileReadReplySchema.parse({ path: "src/a.ts", text: "hello", truncated: false })
    expect(reply.text).toBe("hello")
    expect(MAX_EDIT_FILE_BYTES).toBeGreaterThan(0)
  })

  test("file.write answers the bytes it took, and cannot claim more than the edit ceiling (§10)", () => {
    expect(FileWriteReplySchema.parse({ path: "src/a.ts", bytes: 5 }).bytes).toBe(5)
    expect(() =>
      FileWriteReplySchema.parse({ path: "src/a.ts", bytes: MAX_EDIT_FILE_BYTES + 1 }),
    ).toThrow()
    expect(MAX_TOOL_OUTPUT_BYTES).toBeGreaterThan(0)
  })
})

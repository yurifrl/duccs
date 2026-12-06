import { describe, expect, test } from "bun:test"

import { z } from "zod"

import type { Tool, ToolResult, ToolSpec } from "../src/tools"

describe("ToolResult", () => {
  test("a tool returns text, a rendered part and an optional park (§5)", () => {
    const result: ToolResult = {
      output: "wrote 12 lines",
      part: { type: "text", text: "wrote 12 lines" },
      park: { wait: "ask:grace:1", until: 1_700_000_100_000 },
    }
    expect(result.park?.wait).toBe("ask:grace:1")
  })
})

describe("ToolSpec", () => {
  test("the crash rule travels with the signature, so the engine and the core share one field (§5)", () => {
    const spec: ToolSpec = {
      name: "read_file",
      description: "Read one file.",
      parameters: z.object({ path: z.string() }),
      afterCrash: "rerun",
    }
    expect(spec.afterCrash).toBe("rerun")
  })
})

describe("Tool", () => {
  test("a tool's parameters cross the port as a schema, never a closure (§5)", () => {
    const tool: Tool = {
      name: "read_file",
      description: "Read one file.",
      parameters: z.object({ path: z.string() }),
      afterCrash: "rerun",
      execute: async () => ({ output: "" }),
    }
    expect(tool.parameters.safeParse({ path: "a.ts" }).success).toBe(true)
    expect(tool.afterCrash).toBe("rerun")
  })
})

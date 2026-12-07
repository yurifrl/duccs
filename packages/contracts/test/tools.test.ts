import { describe, expect, test } from "bun:test"

import { z } from "zod"

import type { CoreServices } from "../src/plugin"
import {
  HOME_MOUNT,
  SKILLS_MOUNT,
  skillMount,
  type Tool,
  type ToolContext,
  type ToolResult,
  type ToolSpec,
  WATCH_MOUNT,
  WORK_MOUNT,
} from "../src/tools"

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

describe("ToolContext", () => {
  test("a tool reads the config of the capability that granted it (§3, §7)", async () => {
    const context: ToolContext = {
      roomId: "room-1",
      duckId: "duck-1",
      conversationId: "conv-1",
      callId: "call-1",
      config: { renderer: "html", sites: ["docs.example.com"] },
      mounts: { [WORK_MOUNT]: "/tmp/duck/work" },
      progress: () => {},
      services: {} as CoreServices,
    }
    const tool: Tool = {
      name: "show_page",
      description: "Show one page.",
      parameters: z.object({ path: z.string() }),
      afterCrash: "rerun",
      execute: async (_args, ctx) => ({ output: JSON.stringify(ctx.config ?? null) }),
    }

    expect(await tool.execute({ path: "/a" }, context)).toEqual({
      output: '{"renderer":"html","sites":["docs.example.com"]}',
    })
  })

  test("a tool names its folders by the mount constants, one per skill (§7)", () => {
    const mounts = {
      [WORK_MOUNT]: "/tmp/duck/work",
      [HOME_MOUNT]: "/tmp/duck/home",
      [skillMount("review")]: "/tmp/duck/skills/review",
      [WATCH_MOUNT]: "/tmp/project",
    }

    expect(Object.keys(mounts)).toEqual(["/work", "/home", "/skills/review", "/watch"])
    expect(skillMount("review")).toBe(`${SKILLS_MOUNT}/review`)
  })
})

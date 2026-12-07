import { describe, expect, test } from "bun:test"
import type { CoreServices, DuckInput, HarnessTurn, MessagePart } from "@duck/contracts"
import { z } from "zod"

import { CLAUDE_DRIVER_ID, createClaudeDriver, type RunQuery } from "./driver"

const INPUT = {
  spec: { id: "loop", limits: { maxTurns: 4, turnTimeoutMs: 5_000 } },
  roomId: "room_1",
  conversationId: "room_1#loop",
  instruction: "explain the loop",
  digest: "",
  blind: false,
} as unknown as DuckInput

interface Scripted {
  options?: Record<string, unknown>
  prompt?: unknown
}

/** A harness that records what it was asked, and a state port over a map. */
function fakes(overrides: Partial<HarnessTurn> = {}) {
  const said: MessagePart[] = []
  const calls: { name: string; args: unknown }[] = []
  const state = new Map<string, unknown>()
  const turn: HarnessTurn = {
    system: "You are a duck.",
    tools: [{ name: "post_block", description: "posts a block", parameters: z.object({ text: z.string() }) }],
    mounts: {},
    call: async (request) => {
      calls.push({ name: request.name, args: request.args })
      return { output: "posted", part: { type: "text", text: "a block" } }
    },
    say: (part) => {
      said.push(part)
    },
    ...overrides,
  }
  const services = {
    harness: { open: async () => turn },
    state: {
      get: async (key: string) => state.get(key),
      set: async (key: string, value: unknown) => {
        state.set(key, value)
      },
    },
  } as unknown as CoreServices
  return { services, said, calls, state }
}

/** A run that yields scripted SDK messages and, when asked, calls the duck's first tool. */
function scripted(seen: Scripted, callTool: boolean, end: Record<string, unknown> = { type: "result", subtype: "success" }): RunQuery {
  return ((params: { prompt: unknown; options: Record<string, unknown> }) => {
    seen.options = params.options
    seen.prompt = params.prompt
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sess_1" }
      if (callTool) {
        const servers = params.options["mcpServers"] as Record<string, { instance: { _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<unknown> }> } }>
        await servers["duck"]!.instance._registeredTools["post_block"]!.handler({ text: "hi" }, {})
      }
      yield { type: "assistant", message: { content: [{ type: "text", text: "What does the loop read first?" }] } }
      yield end
    })()
  }) as unknown as RunQuery
}

describe("the Claude agent driver", () => {
  test("is registered under the id a duck's spec names", () => {
    expect(createClaudeDriver(fakes().services).id).toBe(CLAUDE_DRIVER_ID)
  })

  test("hands the SDK the duck's prompt and only the duck's tools", async () => {
    const seen: Scripted = {}
    const { services } = fakes()

    await createClaudeDriver(services, scripted(seen, false)).run(INPUT)

    expect(seen.prompt).toBe("explain the loop")
    expect(seen.options?.["systemPrompt"]).toBe("You are a duck.")
    expect(seen.options?.["tools"]).toEqual([])
    expect(seen.options?.["allowedTools"]).toEqual(["mcp__duck__post_block"])
    expect(seen.options?.["settingSources"]).toEqual([])
    expect(seen.options?.["maxTurns"]).toBe(4)
  })

  test("returns the tool's part and the text in the order the turn made them, and shows the text live", async () => {
    const { services, said, calls } = fakes()

    const parts = await createClaudeDriver(services, scripted({}, true)).run(INPUT)

    expect(calls).toEqual([{ name: "post_block", args: { text: "hi" } }])
    expect(parts).toEqual([
      { type: "text", text: "a block" },
      { type: "text", text: "What does the loop read first?" },
    ])
    expect(said).toEqual([{ type: "text", text: "What does the loop read first?" }])
  })

  test("keeps the session per conversation and resumes it on the next turn", async () => {
    const { services, state } = fakes()
    const driver = createClaudeDriver(services, scripted({}, false))
    await driver.run(INPUT)
    expect(state.get("session:room_1#loop")).toBe("sess_1")

    const seen: Scripted = {}
    await createClaudeDriver(services, scripted(seen, false)).run(INPUT)
    expect(seen.options?.["resume"]).toBe("sess_1")
  })

  test("fails the turn when the agent ends without an answer", async () => {
    const { services } = fakes()
    const run = scripted({}, false, { type: "result", subtype: "error_max_turns" })

    expect(createClaudeDriver(services, run).run(INPUT)).rejects.toThrow("error_max_turns")
  })

  test("names a model only when the duck's spec names a Claude one", async () => {
    const claude: Scripted = {}
    await createClaudeDriver(fakes({ model: { provider: "anthropic", model: "claude-haiku-5-5" } }).services, scripted(claude, false)).run(INPUT)
    expect(claude.options?.["model"]).toBe("claude-haiku-5-5")

    const other: Scripted = {}
    await createClaudeDriver(fakes({ model: { provider: "aihub", model: "deepseek" } }).services, scripted(other, false)).run(INPUT)
    expect(other.options?.["model"]).toBeUndefined()
  })
})

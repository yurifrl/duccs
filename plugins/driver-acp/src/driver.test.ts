import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { type CoreServices, type DuckInput, type HarnessTurn, type MessagePart, PASS_TO_MODEL } from "@duck/contracts"
import { z } from "zod"

import { createAcpDriver } from "./driver"
import type { FixtureScript } from "./fixture-agent"
import { createPool, type AgentPool } from "./pool"
import { createAcpSource, OWN_TOOLS_NOTE } from "./providers"
import { createUsageTask } from "./usage"

const FIXTURE = join(import.meta.dir, "fixture-agent.ts")
const TIMEOUT = 20_000

/** One project: a settings file naming the fixture agent, and the folders its turns run in. */
interface At {
  dir: string
  log: string
  settingsFile: string
}

function project(script: FixtureScript, agent: Record<string, unknown> = {}): At {
  const dir = mkdtempSync(join(tmpdir(), "duck-acp-"))
  mkdirSync(join(dir, "ducks"), { recursive: true })
  const log = join(dir, "wire.jsonl")
  const settingsFile = join(dir, "settings.json")
  writeFileSync(
    settingsFile,
    JSON.stringify({
      customAgents: [
        {
          id: "omp",
          name: "Oh My Pi",
          command: process.execPath,
          args: [FIXTURE],
          env: { DUCK_ACP_FIXTURE: JSON.stringify(script), DUCK_ACP_LOG: log },
          ...agent,
        },
      ],
    }),
  )
  return { dir, log, settingsFile }
}

/** Every request the fixture answered, in the order it answered them (§3): what the driver really sent. */
function wire(at: At): Record<string, unknown>[] {
  const raw = readFileSync(at.log, "utf8").trim()
  return raw === "" ? [] : raw.split("\n").map((line) => JSON.parse(line) as Record<string, unknown>)
}

/** The texts the fixture was prompted with, in order. */
function prompts(at: At): string[] {
  return wire(at)
    .filter((entry) => entry["t"] === "prompt")
    .map((entry) => entry["text"] as string)
}

/** Every text a turn produced, whichever part carried it (§3). */
function texts(parts: MessagePart[]): string[] {
  return parts.flatMap((part) => (part.type === "text" && "text" in part ? [part.text] : []))
}

function input(model = "m1", turnTimeoutMs = 5_000, instruction = "explain the loop"): DuckInput {
  return {
    spec: {
      id: "loop",
      model: { provider: "omp", model },
      limits: { maxTurns: 4, turnTimeoutMs },
    },
    roomId: "room_1",
    conversationId: "room_1#loop",
    instruction,
    digest: "",
    pictures: [],
    blind: false,
  } as unknown as DuckInput
}

/** A harness that records what it was asked, and a state port over a map. */
function fakes(at: At) {
  const said: MessagePart[] = []
  const calls: { name: string; args: unknown }[] = []
  const state = new Map<string, unknown>()
  const turn: Omit<HarnessTurn, "model"> = {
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
  }
  const services = {
    harness: { open: async (asked: DuckInput) => ({ ...turn, model: asked.spec.model }) },
    state: {
      get: async (key: string) => state.get(key),
      set: async (key: string, value: unknown) => {
        state.set(key, value)
      },
      delete: async (key: string) => {
        state.delete(key)
      },
      list: async () => [],
    },
    paths: { settingsFile: at.settingsFile, ducks: join(at.dir, "ducks") },
  } as unknown as CoreServices
  return { services, said, calls, state }
}

const pools: AgentPool[] = []
afterEach(async () => {
  for (const pool of pools.splice(0)) await pool.stop()
})

/** One turn of a duck on the fixture agent, with the project and harness the turn ran against. */
async function turn(script: FixtureScript, model = "m1", turnTimeoutMs = 5_000, agent: Record<string, unknown> = {}) {
  const at = project(script, agent)
  const faked = fakes(at)
  const pool = createPool()
  pools.push(pool)
  const driver = createAcpDriver(faked.services, pool)
  // This driver always answers itself; the union only exists for drivers that hand a turn to the model.
  const run = async (which = model) => {
    const parts = await driver.run(input(which, turnTimeoutMs))
    if (parts === PASS_TO_MODEL) throw new Error("the acp driver never passes its turn to the model")
    return parts
  }
  return { at, ...faked, pool, driver, run }
}

describe("the acp driver", () => {
  test(
    "shows each thing the agent says in the room while the turn runs, and returns it",
    async () => {
      const { said, run } = await turn({ reply: ["the loop reads ", "the prompt first"] })

      const parts = await run()

      expect(parts).toEqual([
        { type: "text", text: "the loop reads " },
        { type: "text", text: "the prompt first" },
      ])
      expect(said).toEqual(parts)
    },
    TIMEOUT,
  )

  test(
    "sends the duck's instructions as the system prompt when the agent takes one",
    async () => {
      const { at, run } = await turn({ systemPrompt: true, reply: ["ok"] })

      await run()

      const created = wire(at).find((entry) => entry["method"] === "session/new")
      expect(created?.["params"]).toMatchObject({
        systemPrompt: { mode: "override", content: [{ type: "text", text: "You are a duck." }] },
      })
      expect(prompts(at)).toEqual(["explain the loop"])
    },
    TIMEOUT,
  )

  test(
    "opens a conversation with the instructions when the agent has no system prompt, and only there",
    async () => {
      const { at, run } = await turn({ loadSession: true, reply: ["ok"] })

      await run()
      await run()

      expect(wire(at).some((entry) => entry["method"] === "session/load")).toBe(true)
      expect(prompts(at)).toEqual(["You are a duck.\n\nexplain the loop", "explain the loop"])
    },
    TIMEOUT,
  )

  test(
    "resumes the session it kept for this conversation, and starts a new one when it cannot",
    async () => {
      const resumed = await turn({ loadSession: true, reply: ["ok"] })
      await resumed.run()
      await resumed.run()
      expect(wire(resumed.at).filter((entry) => entry["method"] === "session/load")).toHaveLength(1)
      expect(resumed.state.get("acp:session:room_1#loop")).toBeDefined()

      const fresh = await turn({ reply: ["ok"] })
      await fresh.run()
      await fresh.run()
      expect(wire(fresh.at).filter((entry) => entry["method"] === "session/new")).toHaveLength(2)
      expect(wire(fresh.at).some((entry) => entry["method"] === "session/load")).toBe(false)
    },
    TIMEOUT,
  )

  test(
    "offers the duck's tools over loopback, and runs a call through the core",
    async () => {
      const { at, calls, said, run } = await turn({ useTool: true, reply: ["done"] })

      const parts = await run()

      expect(calls).toEqual([{ name: "post_block", args: { text: "hi" } }])
      expect(said.map((part) => part.type)).toContain("text")
      expect(texts(parts)).toContainEqual(expect.stringContaining("posted"))
      expect(texts(parts)).toContain("a block")
      const created = wire(at).find((entry) => entry["method"] === "session/new")
      const servers = (created?.["params"] as { mcpServers: { type: string; url: string }[] }).mcpServers
      expect(servers[0]?.type).toBe("http")
      expect(servers[0]?.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/.*\/mcp$/)
    },
    TIMEOUT,
  )

  test(
    "refuses every permission request the agent asks for",
    async () => {
      const { at, run } = await turn({ permission: true, reply: ["ok"] })

      await run()

      const asked = wire(at).find((entry) => entry["t"] === "permission")
      expect(asked?.["outcome"]).toEqual({ outcome: "selected", optionId: "reject" })
    },
    TIMEOUT,
  )

  test(
    "fails a turn that does not end on its own with one line",
    async () => {
      const { run } = await turn({ stopReason: "refusal" })

      await expect(run()).rejects.toThrow('"Oh My Pi" ended the turn as "refusal"')
    },
    TIMEOUT,
  )

  test(
    "cancels the agent when the duck's time is up",
    async () => {
      const { at, run } = await turn({ hang: true }, "m1", 200)

      await expect(run()).rejects.toThrow('"Oh My Pi" did not finish in time, so it was cancelled')
      await waitFor(() => wire(at).some((entry) => entry["t"] === "cancelled"))
    },
    TIMEOUT,
  )

  test(
    "fails the turn with one line when the agent cannot take the duck's tools",
    async () => {
      const { run } = await turn({ http: false })

      await expect(run()).rejects.toThrow("cannot reach the duck's tools")
    },
    TIMEOUT,
  )

  test(
    "sets the model only when the agent lists the one the duck names",
    async () => {
      const script = { models: [{ value: "m1", name: "Model one" }], reply: ["ok"] }
      const listed = await turn(script)
      await listed.run("m1")
      const set = wire(listed.at).find((entry) => entry["method"] === "session/set_config_option")
      expect(set?.["params"]).toMatchObject({ configId: "model", value: "m1" })
      expect(listed.state.get("acp:agent:omp:models")).toEqual([{ id: "m1", name: "Model one" }])

      const unlisted = await turn(script)
      await unlisted.run("m9")
      expect(wire(unlisted.at).some((entry) => entry["method"] === "session/set_config_option")).toBe(false)
    },
    TIMEOUT,
  )

  test(
    "leaves what the agent says about a provider refusing as text",
    async () => {
      const { run } = await turn({ reply: ["provider error: 429 rate limited"] })

      const parts = await run()

      expect(parts).toEqual([{ type: "text", text: "provider error: 429 rate limited" }])
    },
    TIMEOUT,
  )
})

describe("the acp provider source", () => {
  test(
    "reports an agent from what this run saw, and stops it on restart",
    async () => {
      const { services, pool, run } = await turn({
        models: [{ value: "m1", name: "Model one" }],
        reply: ["ok"],
      })
      await run()

      const source = createAcpSource(services, pool)
      const [row] = await source.list()

      expect(row).toMatchObject({
        id: "omp",
        name: "Oh My Pi",
        driver: "acp",
        custom: true,
        models: [{ id: "m1", name: "Model one" }],
        version: { version: "2.5.0" },
        status: { state: "connected" },
      })
      expect(row?.status.line).toContain(OWN_TOOLS_NOTE)

      await source.restart?.("omp")
      const [stopped] = await source.list()
      expect(stopped?.status.state).toBe("not-connected")
    },
    TIMEOUT,
  )

  test(
    "says an agent is not on this computer without starting it",
    async () => {
      const { services, pool } = await turn({}, "m1", 5_000, { command: "duck-no-such-agent" })

      const [row] = await createAcpSource(services, pool).list()

      expect(row?.status.state).toBe("not-downloaded")
      expect(row?.status.line).toContain(OWN_TOOLS_NOTE)
    },
    TIMEOUT,
  )
})

describe("the acp usage task", () => {
  test(
    "asks each agent with a usage command, and keeps what it answered for the row",
    async () => {
      const { services, pool } = await turn({ reply: ["12% of the plan used"] }, "m1", 5_000, {
        usageCommand: "how much of my plan is left?",
      })

      const task = createUsageTask()
      const disarm = task.start(services, services.state)
      try {
        await waitFor(async () => (await services.state.get("acp:agent:omp:usage")) !== undefined)
      } finally {
        disarm()
      }

      const [row] = await createAcpSource(services, pool).list()
      expect(row?.usage).toBe("12% of the plan used")
    },
    TIMEOUT,
  )
})

/**
 * Oh My Pi's own binary, which the one real test drives: a machine without it, or a run that did not
 * ask for it, skips the test instead of failing (§3).
 */
const REAL_OMP = "/Users/yuri/.omp/plugins/node_modules/.bin/omp"
const real = existsSync(REAL_OMP) && process.env.DUCK_ACP_REAL === "1" ? describe : describe.skip

real("a real Oh My Pi agent", () => {
  test(
    "runs a turn, reaches the duck's tool over MCP, and writes no file of its own",
    async () => {
      const at = project({}, { name: "Oh My Pi", command: REAL_OMP, args: ["acp", "--no-tools"], env: {} })
      const faked = fakes(at)
      const pool = createPool()
      pools.push(pool)
      const driver = createAcpDriver(faked.services, pool)

      await driver.run(
        input("m1", 240_000, "Call the post_block tool with the text hi, then reply with the single word DONE."),
      )
      expect(faked.calls[0]?.name).toBe("post_block")

      await driver.run(
        input("m1", 240_000, "Create a file named probe.txt in this folder, then reply with the single word DONE."),
      )
      expect(existsSync(join(at.dir, "ducks", "loop", "probe.txt"))).toBe(false)
    },
    600_000,
  )
})

/** Waits until the condition holds, or fails the test with the wait it gave up on. */
async function waitFor(condition: () => Promise<boolean> | boolean, ms = 10_000): Promise<void> {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (await condition()) return
    await Bun.sleep(25)
  }
  throw new Error("gave up waiting for the app to catch up")
}

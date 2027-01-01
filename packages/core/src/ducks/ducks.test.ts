import {
  type Capability,
  type DuckDriver,
  type DuckSpec,
  MODEL_DRIVER_ID,
  type ProviderSource,
  type RoomKind,
  SILENT_REPLY,
  type Tool,
} from "@duck/contracts"
import { describe, expect, test } from "bun:test"

import { openDocumentStore } from "../storage/documents"
import { duckSpec, engineSource, scriptedEngine } from "../testing"
import { buildSections, joinSections, REPLY_RULES, spokenParts } from "./prompt"
import { openDuckRegistry, type DuckRegistry } from "./registry"
import { conversationFor, grantsFor, mountsFor, parseConversation, resolveDuck } from "./resolve"
import { isPassingProviderError } from "./session"
import { z } from "zod"

function registry(): DuckRegistry {
  return openDuckRegistry({ documents: openDocumentStore({ engine: scriptedEngine() }) })
}

function spec(overrides: Partial<DuckSpec> = {}): DuckSpec {
  return duckSpec({ ...overrides })
}

describe("duck registry", () => {
  test("every save writes a new version, and an older one stays readable", async () => {
    const ducks = registry()

    const first = await ducks.save(spec({ id: "quack", instructions: "v1 rules" }))
    const second = await ducks.save(spec({ id: "quack", instructions: "v2 rules" }), first.version)

    expect(first.version).toBe(1)
    expect(second.version).toBe(2)
    expect((await ducks.get("quack"))?.instructions).toBe("v2 rules")
    expect((await ducks.version("quack", 1))?.instructions).toBe("v1 rules")
    expect(await ducks.versions("quack")).toEqual([1, 2])
    expect((await ducks.list()).map((duck) => duck.id)).toEqual(["quack"])
  })

  test("a stale edit, import or rollback cannot replace the winner or its history", async () => {
    const ducks = registry()
    const base = await ducks.save(spec({ id: "quack" }))
    const edits = ["red", "green"].map((name) => ({ ...base.spec, name }))
    const results = await Promise.allSettled(edits.map((draft) => ducks.save(draft, base.version)))
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1)
    const winner = edits[results.findIndex((result) => result.status === "fulfilled")]
    expect(await ducks.version("quack", 2)).toEqual(winner)
    await expect(ducks.save(base.spec)).rejects.toThrow("conflict")
    await expect(ducks.rollback("quack", 1, base.version)).rejects.toThrow("conflict")
    expect(await ducks.get("quack")).toEqual(winner)
    expect(await ducks.versions("quack")).toEqual([1, 2])
  })

  test("a rollback writes the old spec forward as a new version", async () => {
    const ducks = registry()

    await ducks.save(spec({ id: "quack", instructions: "v1 rules" }))
    await ducks.save(spec({ id: "quack", instructions: "v2 rules" }), 1)
    const rolled = await ducks.rollback("quack", 1, 2)

    expect(rolled.version).toBe(3)
    expect((await ducks.get("quack"))?.instructions).toBe("v1 rules")
    expect(await ducks.versions("quack")).toEqual([1, 2, 3])
  })

  test("production refuses a file trigger on create, edit or rollback without changing history", async () => {
    const documents = openDocumentStore({ engine: scriptedEngine() })
    const local = openDuckRegistry({ documents })
    const production = openDuckRegistry({ documents, storageMode: "production" })
    const routine = { id: "r", name: "Review", instruction: "Review the change." }
    const watch = spec({ id: "reader", routines: [{ ...routine, on: { kind: "file", pattern: "**/*.c" } }] })
    const rejected = { code: "invalid-settings" }
    await expect(production.save(watch)).rejects.toMatchObject(rejected)
    expect(await production.versions(watch.id)).toEqual([])
    const first = await local.save(watch)
    const next = await production.save({
      ...watch, routines: [{ ...routine, on: { kind: "message", pattern: "Review" } }],
    }, first.version)
    await expect(production.save(watch, next.version)).rejects.toMatchObject(rejected)
    await expect(production.rollback(watch.id, first.version, next.version)).rejects.toMatchObject(rejected)
    expect(await production.versions(watch.id)).toEqual([1, 2])
    expect(await production.get(watch.id)).toEqual(next.spec)
    expect((await local.rollback(watch.id, first.version, next.version)).spec).toEqual(watch)
  })

  test("a rollback to a version that was never written is refused", async () => {
    const ducks = registry()
    await ducks.save(spec({ id: "quack" }))

    await expect(ducks.rollback("quack", 9, 1)).rejects.toThrow("no version 9")
  })

  test("a stored spec the current schema no longer accepts is passed over", async () => {
    const engine = scriptedEngine()
    const ducks = openDuckRegistry({ documents: openDocumentStore({ engine }) })
    await ducks.save(spec({ id: "cpp", name: "C++ Duck Tutor" }))
    // A spec the old system-duck kind wrote before this build dropped that kind.
    const stale = { ...spec({ id: "watcher", name: "Watcher" }), origin: "system" }
    engine.stored.set("duck-spec\u0000watcher", {
      kind: "duck-spec",
      id: "watcher",
      version: 1,
      body: stale,
    })
    engine.stored.set("duck-spec\u0000watcher@1", {
      kind: "duck-spec",
      id: "watcher@1",
      version: 1,
      body: stale,
    })

    expect((await ducks.list()).map((duck) => duck.id)).toEqual(["cpp"])
    expect(await ducks.get("watcher")).toBeUndefined()
    expect(await ducks.version("watcher", 1)).toBeUndefined()
  })
})

describe("prompt assembly", () => {
  const tool: Tool = {
    name: "echo",
    description: "says it back",
    parameters: z.object({ text: z.string() }),
    afterCrash: "rerun",
    execute: async () => ({ output: "ok" }),
  }
  const capability: Capability = {
    id: "blocks",
    description: "Blocks a duck can post.",
    configSchema: z.object({}),
    tools: [tool],
    promptSection: "You can post blocks.",
    replay: "real",
  }

  test("no skills does not crash, even when the field is missing", () => {
    const input: Record<string, unknown> = {
      spec: spec({ instructions: "Be helpful." }),
      kind: "channel",
      memories: [],
      capabilities: [],
    }
    // Deliberately drop skills to test the runtime guard
    const raw = buildSections(input as unknown as Parameters<typeof buildSections>[0])
    expect(raw.length).toBeGreaterThan(0)
    expect(raw.find((s) => s.id === "skills")).toBeUndefined()
  })

  test("sections come in the design's order, capabilities last", () => {
    const sections = buildSections({
      spec: spec({ instructions: "Explain with diagrams.", replyStyle: "Short." }),
      kind: "channel",
      memories: ["the build is Bun"],
      capabilities: [{ capability, config: {} }],
      skills: [],
    })

    expect(sections.map((section) => section.id)).toEqual([
      "base",
      "instructions",
      "reply-style",
      "memories",
      "capability:blocks",
    ])
    expect(sections.map((section) => section.order)).toEqual([10, 20, 30, 40, 60])
  })

  test("a section with nothing in it is left out", () => {
    const sections = buildSections({
      spec: spec({ instructions: "", replyStyle: undefined }),
      kind: "channel",
      memories: [],
      capabilities: [],
      skills: [],
    })

    expect(sections.map((section) => section.id)).toEqual(["base"])
  })

  test("the joined system text is the sections in order", () => {
    const sections = buildSections({
      spec: spec({ instructions: "Second.", replyStyle: "Third." }),
      kind: "channel",
      memories: [],
      capabilities: [],
      skills: [],
    })

    const text = joinSections([...sections].reverse())
    expect(text.indexOf("Second.")).toBeLessThan(text.indexOf("Third."))
    expect(text.indexOf("Third.")).toBeGreaterThan(0)
  })
})

describe("deciding whether to reply", () => {
  const baseIn = (kind: RoomKind) =>
    buildSections({ spec: duckSpec(), kind, memories: [], capabilities: [], skills: [] })[0]?.text

  test("every duck in a channel is told the reply rules and the reply that means silence", () => {
    expect(baseIn("channel")).toContain(REPLY_RULES.channel)
    expect(REPLY_RULES.channel).toContain(SILENT_REPLY)
  })

  test("the duck in a direct message is told to answer, and never how to stay silent", () => {
    expect(baseIn("direct")).toContain(REPLY_RULES.direct)
    expect(baseIn("direct")).not.toContain(REPLY_RULES.channel)
    expect(baseIn("direct")).not.toContain(SILENT_REPLY)
  })

  test("the silent reply is dropped, and anything else the turn wrote is kept", () => {
    expect(spokenParts([{ type: "text", text: ` ${SILENT_REPLY}\n` }])).toEqual([])
    expect(spokenParts([{ type: "text", text: `I will stay ${SILENT_REPLY} on this` }])).toHaveLength(1)
    expect(
      spokenParts([
        { type: "text", text: "Here." },
        { type: "text", text: SILENT_REPLY },
      ]),
    ).toEqual([{ type: "text", text: "Here." }])
  })
})

describe("resolving a duck", () => {
  test("a duck's tools are the union of its granted capabilities, and its model falls back to the app's", async () => {
    const tool: Tool = {
      name: "echo",
      description: "says it back",
      parameters: z.object({}),
      afterCrash: "rerun",
      execute: async () => ({ output: "ok" }),
    }
    const capability: Capability = {
      id: "blocks",
      description: "Blocks a duck can post.",
      configSchema: z.object({}),
      tools: [tool],
      promptSection: "You can post blocks.",
      replay: "real",
    }

    const resolved = await resolveDuck(spec({ capabilities: [{ id: "blocks", config: {} }] }), {
      roomId: "room_1",
      kind: "channel" as const,
      catalog: {
        capabilities: { blocks: capability },
        drivers: {},
        providers: { engine: engineSource(["openai"]) },
      },
      defaultModel: { provider: "openai", model: "gpt-5" },
      paths: { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" },
    })

    expect(resolved.tools.map((entry) => entry.name)).toEqual(["echo"])
    expect(resolved.model).toEqual({ provider: "openai", model: "gpt-5" })
    expect(resolved.driver).toBe("model")
    expect(resolved.system).toContain("You can post blocks.")
    expect(resolved.conversationId).toBe(conversationFor("room_1", resolved.spec.id))
    expect(parseConversation(resolved.conversationId)).toEqual({
      roomId: "room_1",
      duckId: resolved.spec.id,
    })
  })

  test("two resolutions of one duck assemble the same prompt, so the provider can cache it", async () => {
    const capability: Capability = {
      id: "blocks",
      description: "Blocks a duck can post.",
      configSchema: z.object({}),
      tools: [],
      promptSection: "You can post blocks.",
      replay: "real",
    }
    const options = {
      roomId: "room_1",
      kind: "channel" as const,
      catalog: {
        capabilities: { blocks: capability },
        drivers: {},
        providers: { engine: engineSource(["openai"]) },
      },
      defaultModel: { provider: "openai", model: "gpt-5" },
      paths: { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" },
    }
    const duck = spec({ capabilities: [{ id: "blocks", config: {} }] })

    const first = await resolveDuck(duck, options)
    await new Promise((resolve) => setTimeout(resolve, 5))
    const second = await resolveDuck(duck, options)

    // Nothing in the prompt is a clock, an id or a counter: the same duck is the same
    // bytes, which is what lets a provider cache it across a room's turns (§3).
    expect(second.system).toBe(first.system)
    expect(first.system.length).toBeGreaterThan(capability.promptSection.length)
  })

  test("a duck with no model of its own and no app default is refused", async () => {
    await expect(
      resolveDuck(spec({ model: undefined }), {
        roomId: "room_1",
        kind: "channel",
        catalog: { capabilities: {}, drivers: {}, providers: {} },
        paths: { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" },
      }),
    ).rejects.toThrow("no model")
  })

  test("a duck that names a driver no plugin registered is refused by name", async () => {
    await expect(
      resolveDuck(spec({ driver: "ghost" }), {
        roomId: "room_1",
        kind: "channel",
        catalog: { capabilities: {}, drivers: {}, providers: {} },
        defaultModel: { provider: "openai", model: "gpt-5" },
        paths: { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" },
      }),
    ).rejects.toThrow("ghost")
  })

  test("a duck whose model names a provider runs on the driver that provider names (§3)", async () => {
    const claude: DuckDriver = {
      id: "claude-agent",
      async run() {
        return []
      },
    }
    const source: ProviderSource = {
      id: "claude",
      async list() {
        return [
          {
            id: "claude",
            name: "Claude",
            driver: "claude-agent",
            status: { state: "connected", line: "signed in" },
            models: [],
          },
        ]
      },
    }

    const resolved = await resolveDuck(
      spec({ model: { provider: "claude", model: "claude-sonnet-5" } }),
      {
        roomId: "room_1",
        kind: "channel",
        catalog: {
          capabilities: {},
          drivers: { "claude-agent": claude },
          providers: { claude: source },
        },
        paths: { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" },
      },
    )

    // The duck carries no driver of its own: the provider its model names answers which loop runs.
    expect(resolved.driver).toBe(claude)
  })

  test("a duck whose model names a provider no source lists is refused by name (§3)", async () => {
    await expect(
      resolveDuck(spec({ model: { provider: "nowhere", model: "x" } }), {
        roomId: "room_1",
        kind: "channel",
        catalog: { capabilities: {}, drivers: {}, providers: {} },
        paths: { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" },
      }),
    ).rejects.toThrow('names provider "nowhere"')
  })

  test("a provider that names the engine's own loop runs the duck there (§3)", async () => {
    const source: ProviderSource = {
      id: "engine",
      async list() {
        return [
          {
            id: "aihub",
            name: "AIHub",
            driver: MODEL_DRIVER_ID,
            status: { state: "connected", line: "1 model" },
            models: [{ id: "deepseek", name: "DeepSeek" }],
          },
        ]
      },
    }

    const resolved = await resolveDuck(spec({ model: { provider: "aihub", model: "deepseek" } }), {
      roomId: "room_1",
      kind: "channel" as const,
      catalog: { capabilities: {}, drivers: {}, providers: { engine: source } },
      paths: { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" },
    })

    expect(resolved.driver).toBe(MODEL_DRIVER_ID)
  })

  test("only active grants mount their requested roots, independently of skills", () => {
    const duck = spec({ id: "ghost", skills: ["debugging"], capabilities: [{ id: "workspace", config: {} }] })
    const workspace: Capability = {
      id: "workspace", description: "Folders", configSchema: z.object({}),
      tools: [], promptSection: "", replay: "real", mounts: ["/work", "/home"],
    }
    const paths = { rooms: "/p/rooms", ducks: "/p/ducks", skills: "/p/skills" }
    const mounts = (spec: DuckSpec, capabilities: Record<string, Capability>) =>
      mountsFor(spec, grantsFor(spec, { capabilities }), { roomId: "room_1", paths })
    const skills = { "/skills/debugging": "/p/skills/debugging" }
    expect(mounts(duck, {})).toEqual(skills)
    expect(mounts({ ...duck, capabilities: [] }, { workspace })).toEqual(skills)
    expect(mounts(duck, { workspace: { ...workspace, mounts: [] } })).toEqual(skills)
    expect(mounts(duck, { workspace })).toEqual({
      ...skills, "/work": "/p/rooms/room_1/work", "/home": "/p/ducks/ghost/home",
    })
  })
})

describe("a failed run worth offering again", () => {
  test("is a provider status that often clears by itself", () => {
    expect(isPassingProviderError({ reason: "model_error", detail: '401: {"type":"authentication_error"}' })).toBe(true)
    expect(isPassingProviderError({ reason: "model_error", detail: "429: slow down" })).toBe(true)
    expect(isPassingProviderError({ reason: "model_error", detail: "503: unavailable" })).toBe(true)
  })

  test("is not an empty account, a bad request or a run that ended for another reason", () => {
    expect(isPassingProviderError({ reason: "model_error", detail: "402: no credits" })).toBe(false)
    expect(isPassingProviderError({ reason: "model_error", detail: "400: bad request" })).toBe(false)
    expect(isPassingProviderError({ reason: "turn_limit", detail: "10 turns" })).toBe(false)
    expect(isPassingProviderError({ reason: "model_error" })).toBe(false)
  })
})

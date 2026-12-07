import { describe, expect, test } from "bun:test"

import {
  PROMPT_SECTION_SOURCES,
  PromptSectionSourceSchema,
  REACTION_QUEUE_STATES,
  REACTION_STATUSES,
  ReactionRecordSchema,
  ReplayResultSchema,
  ResolvedPromptSchema,
  ResolvedSectionSchema,
} from "../src/workshop"

const RESOLVED = {
  duckId: "ada",
  roomId: "room-1",
  system: "You are Ada.\n\nYou draw canvases.",
  sections: [
    { id: "base", order: 0, text: "You are Ada.", source: "base" },
    { id: "instructions", order: 10, text: "Draw.", source: "instructions" },
    {
      id: "capability:canvas",
      order: 60,
      text: "You draw canvases.",
      source: "capability",
      sourceId: "canvas",
    },
  ],
  tools: [{ name: "canvas_create", description: "Draw a canvas.", source: "canvas" }],
  input: { instruction: "look at src/a.ts", digest: "a.ts changed", blind: false },
  model: { provider: "anthropic", model: "claude" },
  estimate: { tokens: 1200, costUsd: 0.004 },
}

describe("ResolvedPromptSchema", () => {
  test("the exact system text, its ordered sections with their source, the tools and the input (§8)", () => {
    const resolved = ResolvedPromptSchema.parse(RESOLVED)
    expect(resolved.sections.map((section) => section.id)).toEqual([
      "base",
      "instructions",
      "capability:canvas",
    ])
    expect(resolved.sections[2]?.sourceId).toBe("canvas")
    expect(resolved.tools[0]?.source).toBe("canvas")
    expect(resolved.estimate.tokens).toBe(1200)
  })

  test("a section's source is one of the seven the core can write (§8)", () => {
    expect([...PROMPT_SECTION_SOURCES]).toEqual([
      "base",
      "instructions",
      "reply-style",
      "memories",
      "skills",
      "capability",
      "hook",
    ])
    expect(() => PromptSectionSourceSchema.parse("guess")).toThrow()
    expect(() =>
      ResolvedSectionSchema.parse({ id: "x", order: 0, text: "", source: "guess" }),
    ).toThrow()
  })

  test("a bare spec resolves without a room, so the workshop can preview an unsaved duck (§8)", () => {
    const bare = ResolvedPromptSchema.parse({ ...RESOLVED, roomId: undefined })
    expect(bare.roomId).toBeUndefined()
  })
})

describe("ReplayResultSchema", () => {
  test("a replay answers the parts it would have posted, its timings and its cost, in a scratch conversation (§8)", () => {
    const replay = ReplayResultSchema.parse({
      conversationId: "replay:ada",
      parts: [
        { type: "text", text: "it would say this" },
        { type: "data-summary", data: { title: "one", items: ["a"] } },
      ],
      timings: { firstTokenMs: 120, totalMs: 900 },
      tokens: 300,
      costUsd: 0.001,
    })
    expect(replay.parts).toHaveLength(2)
    expect(replay.parts[1]?.type).toBe("data-summary")
    expect(replay.timings.totalMs).toBe(900)
  })
})

describe("ReactionRecordSchema", () => {
  const record = {
    id: "reaction-1",
    roomId: "room-1",
    eventId: "change-1",
    duckId: "ada",
    why: "the watcher matched src/**",
    queue: "idle",
    hook: { drop: false, wake: ["grace"] },
    status: "ok",
    tokens: 400,
    costUsd: 0.002,
    timings: { totalMs: 700 },
    at: 1000,
  }

  test("says why a duck answered, where it queued, and how its turn ended (§8)", () => {
    const parsed = ReactionRecordSchema.parse(record)
    expect(parsed.hook.wake).toEqual(["grace"])
    expect(parsed.status).toBe("ok")
  })

  test("a dropped wake is a status, not an absent record, so silence is explainable (§2, §8)", () => {
    expect(REACTION_STATUSES).toContain("dropped")
    expect(ReactionRecordSchema.parse({ ...record, status: "dropped" }).status).toBe("dropped")
    expect(() => ReactionRecordSchema.parse({ ...record, status: "skipped" })).toThrow()
  })

  test("the queue states are the three a conversation can be in (§4, §8)", () => {
    expect([...REACTION_QUEUE_STATES]).toEqual(["idle", "running", "queued"])
    expect(() => ReactionRecordSchema.parse({ ...record, queue: "waiting" })).toThrow()
  })
})

import { describe, expect, test } from "bun:test"

import { z } from "zod"

import {
  type Capability,
  capabilityPrompt,
  DuckBudgetSchema,
  DuckDefinitionSchema,
  DuckMemorySchema,
  type DuckSpec,
  DuckSpecSchema,
  isTriggerAvailable,
  PromptSectionSchema,
  RoutineSchema,
  TriggerSchema,
} from "../src/duck"

const spec: DuckSpec = {
  id: "duck-1",
  name: "Ada",
  title: "Architecture duck",
  description: "Draws structures",
  color: "amber",
  origin: "custom",
  driver: "model",
  instructions: "Explain with figures.",
  blind: false,
  skills: [],
  capabilities: [{ id: "files", config: {} }],
  caresAbout: ["src/**/*.ts"],
  routines: [
    {
      id: "r1",
      name: "on save",
      instruction: "Explain the change",
      on: { kind: "file", pattern: "src/**/*.ts" },
    },
  ],
  tabs: { names: {} },
  limits: {
    maxTurns: 8,
    duckCallDepth: 2,
    turnTimeoutMs: 120_000,
    budgetUsd: 1,
    compaction: { reserveTokens: 1_000, keepRecentTokens: 4_000 },
  },
}

describe("DuckSpec", () => {
  test("accepts a complete duck", () => {
    expect(DuckSpecSchema.parse(spec)).toEqual(spec)
  })

  test("rejects a non-positive turn cap", () => {
    const bad = { ...spec, limits: { ...spec.limits, maxTurns: 0 } }
    expect(() => DuckSpecSchema.parse(bad)).toThrow()
  })

  test("rejects an unknown origin", () => {
    expect(() => DuckSpecSchema.parse({ ...spec, origin: "imported" })).toThrow()
  })
})

describe("Trigger", () => {
  test("production keeps message, comment, schedule and plugin triggers without file watches", () => {
    expect(isTriggerAvailable("file")).toBe(true)
    expect(isTriggerAvailable("file", "local")).toBe(true)
    expect(isTriggerAvailable("file", "production")).toBe(false)
    for (const kind of ["message", "comment", "schedule", "calendar"]) {
      expect(isTriggerAvailable(kind, "production")).toBe(true)
    }
  })

  test("parses each named kind", () => {
    expect(TriggerSchema.parse({ kind: "file", pattern: "*.md" })).toEqual({
      kind: "file",
      pattern: "*.md",
    })
    expect(TriggerSchema.parse({ kind: "schedule", every: "1h" })).toEqual({
      kind: "schedule",
      every: "1h",
    })
    expect(TriggerSchema.parse({ kind: "comment" })).toEqual({ kind: "comment" })
    expect(TriggerSchema.parse({ kind: "message", pattern: "help" })).toEqual({
      kind: "message",
      pattern: "help",
    })
  })

  test("parses a kind this build does not name", () => {
    expect(TriggerSchema.parse({ kind: "calendar", config: { at: 9 } })).toEqual({
      kind: "calendar",
      config: { at: 9 },
    })
  })
})

describe("duck documents", () => {
  test("parses a routine", () => {
    expect(RoutineSchema.parse(spec.routines[0])).toEqual(spec.routines[0])
  })

  test("parses a prompt section", () => {
    expect(PromptSectionSchema.parse({ id: "base", order: 0, text: "You are a duck." })).toEqual({
      id: "base",
      order: 0,
      text: "You are a duck.",
    })
  })

  test("parses memory and budget", () => {
    expect(
      DuckMemorySchema.parse({ duckId: "duck-1", entries: [{ id: "m1", text: "x", at: 1, source: "manual" }] })
        .entries,
    ).toHaveLength(1)
    expect(DuckBudgetSchema.parse({ duckId: "duck-1", tokens: 10, costUsd: 0.01 }).tokens).toBe(10)
  })

  test("rejects a negative token count in the budget", () => {
    expect(() => DuckBudgetSchema.parse({ duckId: "duck-1", tokens: -1, costUsd: 0 })).toThrow()
  })
})

describe("capabilityPrompt", () => {
  const base: Omit<Capability, "promptSection"> = {
    id: "website",
    description: "Read pages.",
    configSchema: z.object({}),
    tools: [],
    replay: "real",
  }

  test("a capability's prompt section is one text, the same for every duck (§3)", () => {
    expect(capabilityPrompt({ ...base, promptSection: "Read pages." }, undefined)).toBe(
      "Read pages.",
    )
  })

  test("or a function of the duck's own config, so a page list is never one text for all (§3)", () => {
    const capability: Capability = {
      ...base,
      promptSection: (config) => {
        if (typeof config !== "object" || config === null || !("sites" in config)) return "No site."
        const sites = config.sites
        if (!Array.isArray(sites)) return "No site."
        return `You may show ${sites.join(", ")}.`
      },
    }
    expect(capabilityPrompt(capability, { sites: ["docs.example.com"] })).toBe(
      "You may show docs.example.com.",
    )
    expect(capabilityPrompt(capability, {})).toBe("No site.")
  })
})

test("old and new module settings coexist, and an unknown module retains its opaque grant", () => {
  const capabilities = [{ id: "absent", config: { untouched: [1, false] } }]
  const duck = { name: "Tester", instructions: "Draw", capabilities }
  expect(DuckDefinitionSchema.parse(duck).tabs.names).toEqual({})
  expect(DuckDefinitionSchema.parse({ ...duck, tabs: { names: { html: "sketch" } } }).capabilities).toEqual(capabilities)
  expect(DuckDefinitionSchema.safeParse({ ...duck, misspelled: true }).success).toBe(false)
})

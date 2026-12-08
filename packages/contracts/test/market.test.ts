import { describe, expect, test } from "bun:test"

import {
  InstallReportSchema,
  MARKET_ENTRY_KINDS,
  MarketEntrySchema,
  MarketInspectionSchema,
  PreviewSchema,
} from "../src/market"

const entry = {
  id: "starter-duck",
  kind: "duck" as const,
  name: "Starter duck",
  tagline: "Reads a folder",
  description: "A duck that reads a folder and explains it.",
  author: "acme",
  license: "MIT",
  tags: ["reading"],
  source: { git: "https://github.com/acme/ducks", ref: "9f1c2d3" },
  tier: "verified" as const,
}

/** One duck's definition, as an inspection carries it (§9). */
const spec = {
  id: "starter-duck",
  name: "starter duck",
  title: "reader",
  description: "reads a folder",
  color: "#6b4a86",
  origin: "installed" as const,
  driver: "model",
  instructions: "",
  blind: false,
  skills: [],
  capabilities: [],
  caresAbout: [],
  routines: [],
  tabs: { names: {} },
  limits: {
    maxTurns: 1,
    duckCallDepth: 1,
    turnTimeoutMs: 1,
    budgetUsd: 1,
    compaction: { reserveTokens: 1, keepRecentTokens: 1 },
  },
}

describe("MarketEntrySchema", () => {
  test("an entry points at its source, pinned to a commit (§9)", () => {
    expect(MarketEntrySchema.parse(entry).source.ref).toBe("9f1c2d3")
  })

  test("an entry without a pinned ref is refused (§9)", () => {
    expect(() =>
      MarketEntrySchema.parse({ ...entry, source: { git: "https://github.com/acme/ducks" } }),
    ).toThrow()
  })

  test("a featured entry needs its shelf block, and only a featured one carries it (§9)", () => {
    expect(() => MarketEntrySchema.parse({ ...entry, tier: "featured" })).toThrow()
    const featured = MarketEntrySchema.parse({
      ...entry,
      tier: "featured",
      featured: {
        rank: 1,
        blurb: "Start here",
        preview: { source: "page", path: "preview/index.html" },
      },
    })
    expect(featured.featured?.rank).toBe(1)
    expect(() =>
      MarketEntrySchema.parse({
        ...entry,
        featured: { rank: 1, blurb: "x", preview: { source: "page", path: "p" } },
      }),
    ).toThrow()
  })

  test("only a skill carries a starter duck (§9)", () => {
    expect(() =>
      MarketEntrySchema.parse({ ...entry, kind: "plugin", starterDuck: spec }),
    ).toThrow()
  })

  test("lists the three kinds a catalog offers (§9)", () => {
    expect([...MARKET_ENTRY_KINDS]).toEqual(["skill", "duck", "plugin"])
  })
})

describe("MarketInspectionSchema", () => {
  test("a duck's inspection carries the definition it would install (§9)", () => {
    const inspected = MarketInspectionSchema.parse({
      kind: "duck",
      name: "starter-duck",
      entryId: "starter-duck",
      commit: "9f1c2d3",
      needs: ["bun"],
      spec,
    })
    expect(inspected.spec?.id).toBe("starter-duck")
  })

  test("an inspection of anything but a duck refuses a spec (§9)", () => {
    expect(() =>
      MarketInspectionSchema.parse({
        kind: "skill",
        name: "starter-duck",
        commit: "9f1c2d3",
        needs: [],
        spec,
      }),
    ).toThrow("only a duck carries its spec")
  })

  test("a skill's inspection carries no spec (§9)", () => {
    const inspected = MarketInspectionSchema.parse({
      kind: "skill",
      name: "notes",
      commit: "9f1c2d3",
      needs: [],
    })
    expect(inspected.spec).toBeUndefined()
  })
})

describe("PreviewSchema", () => {
  test("a preview names the committed page or image (§9)", () => {
    expect(PreviewSchema.parse({ source: "image", path: "preview.png" }).source).toBe("image")
    expect(() => PreviewSchema.parse({ source: "video", path: "a" })).toThrow()
  })
})

describe("InstallReportSchema", () => {
  test("a report carries the inspection, whether it landed and the commit it replaced (§9)", () => {
    const report = InstallReportSchema.parse({
      kind: "duck",
      name: "starter-duck",
      entryId: "starter-duck",
      commit: "9f1c2d3",
      needs: ["bun"],
      spec,
      ok: true,
      previousCommit: "11aa22b",
    })
    expect(report.needs).toEqual(["bun"])
    expect(report.previousCommit).toBe("11aa22b")
    expect(report.ok).toBe(true)
    expect(report.spec?.name).toBe("starter duck")
  })
})

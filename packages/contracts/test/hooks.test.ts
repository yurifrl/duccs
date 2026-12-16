import { describe, expect, test } from "bun:test"

import { emptyDraft, HOOK_NAMES, type HookSubscription } from "../src/hooks"
import { ChangeRecordSchema, type RoomWatch } from "../src/room"

describe("HOOK_NAMES", () => {
  test("names all thirteen hooks, each once (§2)", () => {
    expect(HOOK_NAMES).toHaveLength(13)
    expect(HOOK_NAMES.filter((name, i) => HOOK_NAMES.indexOf(name) === i)).toHaveLength(
      HOOK_NAMES.length,
    )
  })
})

describe("HookSubscription", () => {
  test("a files.changed handler may return a card line (§4)", async () => {
    const change = ChangeRecordSchema.parse({
      id: "chg-1",
      roomId: "room-1",
      path: "src/a.ts",
      at: 1,
      hash: "h",
    })
    const rooms: RoomWatch[] = []
    const sub: Extract<HookSubscription, { hook: "files.changed" }> = {
      hook: "files.changed",
      handler: ({ change }) => ({ line: change.path }),
    }
    expect(await sub.handler({ change, rooms }, emptyDraft("files.changed"))).toEqual({
      line: "src/a.ts",
    })
  })

  test("a duck.wake handler may drop the wake (§2)", async () => {
    const sub: Extract<HookSubscription, { hook: "duck.wake" }> = {
      hook: "duck.wake",
      handler: () => ({ drop: true }),
    }
    const change = ChangeRecordSchema.parse({
      id: "chg-1",
      roomId: "r1",
      path: "src/a.ts",
      at: 1,
      hash: "h",
    })
    expect(
      await sub.handler(
        {
          spec: {
            id: "d",
            name: "d",
            title: "d",
            description: "d",
            color: "c",
            origin: "custom",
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
          },
          event: { kind: "file", id: "chg-1", roomId: "r1", change },
          input: "look",
        },
        emptyDraft("duck.wake"),
      ),
    ).toEqual({ drop: true })
  })

  test("a handler may decline by returning nothing (§2)", async () => {
    const sub: Extract<HookSubscription, { hook: "app.opened" }> = {
      hook: "app.opened",
      handler: () => undefined,
    }
    expect(
      await sub.handler(
        { cursor: { roomId: "r1", files: {}, at: 0 }, awayMs: 0 },
        emptyDraft("app.opened"),
      ),
    ).toBeUndefined()
  })
})

describe("emptyDraft", () => {
  test("starts every list empty and every decision open (§2)", () => {
    expect(emptyDraft("files.changed")).toEqual({ wake: [] })
    expect(emptyDraft("duck.wake")).toEqual({ drop: false, wake: [] })
    expect(emptyDraft("prompt.build")).toEqual({ sections: [] })
    expect(emptyDraft("surface.action")).toEqual({})
  })

  test("hands out a fresh draft each time (§2)", () => {
    emptyDraft("files.complete").choices.push({ path: "/work/src/a.ts", kind: "file" })
    expect(emptyDraft("files.complete").choices).toEqual([])
  })
})

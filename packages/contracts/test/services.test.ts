import { describe, expect, test } from "bun:test"

import type { DocumentWrite } from "../src/documents"
import type { DuckSpec } from "../src/duck"
import type { ConversationEntry } from "../src/engine"
import type { DuckCallOutcome, DuckPort, SurfacePort, TurnPort } from "../src/services"
import type { CardOpen, CardSettle, RoomState, WatchPort } from "../src/watch"

const SPEC: DuckSpec = {
  id: "dana",
  name: "Dana",
  title: "",
  description: "",
  color: "#000",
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
    turnTimeoutMs: 1000,
    budgetUsd: 0,
    compaction: { reserveTokens: 10, keepRecentTokens: 5 },
  },
}

describe("DuckPort", () => {
  test("a call names the room, the caller, the duck and the caller's park key (§5)", async () => {
    const seen: unknown[] = []
    const port: DuckPort = {
      roster: async () => [SPEC],
      handOff: async () => ({ kind: "refused" as const, reason: "unused" }),
      explain: async () => {},
      call: async (request) => {
        seen.push(request)
        return { kind: "started", conversationId: "conv-1/dana", name: "Dana" }
      },
      get: async () => undefined,
      save: async () => {},
    }

    expect((await port.roster("room-1")).map((duck) => duck.id)).toEqual(["dana"])

    const started: DuckCallOutcome = await port.call({
      roomId: "room-1",
      conversationId: "conv-1",
      duckId: "dana",
      question: "what does this loop cost?",
      wait: "wait-1",
    })
    expect(started).toEqual({ kind: "started", conversationId: "conv-1/dana", name: "Dana" })
    expect(seen[0]).toMatchObject({ conversationId: "conv-1", wait: "wait-1" })
  })

  test("a refusal is one line, never a started call (§5)", async () => {
    const port: DuckPort = {
      roster: async () => [],
      handOff: async () => ({ kind: "refused" as const, reason: "unused" }),
      explain: async () => {},
      call: async () => ({ kind: "refused", reason: "dana is already in this chain." }),
      get: async () => undefined,
      save: async () => {},
    }
    const outcome = await port.call({
      roomId: "room-1",
      conversationId: "conv-1>dana",
      duckId: "dana",
      question: "and again?",
      wait: "wait-2",
    })
    expect(outcome.kind).toBe("refused")
  })

  test("an installed duck entry lands as a real duck, read back by id (§3, §9)", async () => {
    const saved = new Map<string, DuckSpec>()
    const port: DuckPort = {
      roster: async () => [...saved.values()],
      handOff: async () => ({ kind: "refused" as const, reason: "unused" }),
      explain: async () => {},
      call: async () => ({ kind: "refused", reason: "unused" }),
      get: async (id) => saved.get(id),
      save: async (spec) => {
        saved.set(spec.id, spec)
      },
    }

    expect(await port.get("dana")).toBeUndefined()
    await port.save(SPEC)
    expect((await port.get("dana"))?.name).toBe("Dana")
  })
})

describe("TurnPort", () => {
  test("a driver submits input and gets only that turn's entries back (§5)", async () => {
    const entries: ConversationEntry[] = [
      { id: "e2", kind: "assistant", content: "the loop is quadratic" },
    ]
    const port: TurnPort = { run: async () => entries }
    const written = await port.run({
      spec: SPEC,
      roomId: "room-1",
      conversationId: "conv-1",
      instruction: "look at src/a.ts",
      digest: "",
      pictures: [],
      blind: true,
    })
    expect(written.map((entry) => entry.id)).toEqual(["e2"])
  })
})

describe("WatchPort", () => {
  test("the core mints the card id the settle carries (§4 steps 2–5)", async () => {
    const settled: CardSettle[] = []
    const state: RoomState = { files: [{ path: "src/a.ts", hash: "abc", size: 3, content: "hi" }] }
    const port: WatchPort = {
      lists: async () => [],
      onListsChanged: () => () => {},
      setList: async () => {},
      state: async () => state,
      saveState: async () => {},
      openCard: async (card: CardOpen) => `card-${card.path}`,
      settleCard: async (card) => {
        settled.push(card)
      },
      noteDigest: async () => {},
      report: () => {},
    }
    expect(await port.lists()).toEqual([])

    const card = await port.openCard({
      roomId: "room-1",
      path: "src/a.ts",
      at: 10,
    })
    await port.settleCard({
      kind: "change",
      roomId: "room-1",
      at: 20,
      change: { id: "change-1", roomId: "room-1", path: "src/a.ts", at: 20, hash: "def" },
      part: { type: "text", text: "changed" },
      runningCard: card,
    })

    expect(card).toBe("card-src/a.ts")
    expect(settled[0]).toMatchObject({ kind: "change", runningCard: "card-src/a.ts" })
  })
})

describe("SurfacePort", () => {
  test("promote answers the writes that publish the draft, so the caller commits them with the part (§6)", async () => {
    const writes: DocumentWrite[] = [
      { kind: "surface", id: "s1@4", body: { id: "s1", version: 4 } },
    ]
    const port: SurfacePort = {
      create: async () => ({
        surface: {
          id: "s1",
          roomId: "room-1",
          ownerDuckId: "duck-1",
          renderer: "json-render",
          placement: "tab",
          title: "Architecture",
          version: 1,
          sourceHash: "a",
        },
        source: {},
      }),
      write: async () => {
        throw new Error("not used")
      },
      draft: async () => {
        throw new Error("not used")
      },
      promote: async () => writes,
      read: async () => undefined,
      versions: async () => [],
      list: async () => [],
      listTabs: async () => [
        {
          tabId: "t1",
          title: "Architecture",
          type: "canvas.json-render",
          renderer: "json-render",
          surfaceId: "s1",
          ownerDuckId: "duck-1",
          version: 4,
        },
      ],
    }

    const created = await port.create({
      roomId: "room-1",
      duckId: "duck-1",
      renderer: "json-render",
      placement: "tab",
      title: "Architecture",
      source: {},
    })
    expect(created.surface.sourceHash).toBe("a")
    expect((await port.promote("conv-1")).map((write) => write.id)).toEqual(["s1@4"])
    expect((await port.listTabs("room-1"))[0]?.type).toBe("canvas.json-render")
  })
})

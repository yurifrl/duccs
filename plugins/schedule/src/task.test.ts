import { afterEach, describe, expect, test } from "bun:test"

import {
  DuckSpecSchema,
  emptyDraft,
  type CoreServices,
  type DocumentWrite,
  type DuckInput,
  type DuckSpec,
  type EngineReader,
  type Routine,
  type StatePort,
  type StoredDocument,
} from "@duck/contracts"

import { appOpenedHook } from "./index"
import {
  createScheduleTask,
  hydrateStamps,
  lastFired,
  recordFired,
  type ScheduleTimers,
} from "./task"

const MINUTE = 60_000

/** One duck with the routines a case gives it; everything else is what the contract requires. */
function duckSpec(routines: Routine[]): DuckSpec {
  return DuckSpecSchema.parse({
    id: "dana",
    name: "Dana",
    title: "Dana",
    description: "Keeps the hall tidy.",
    color: "#c0ffee",
    origin: "custom",
    driver: "model",
    instructions: "Keep the hall tidy.",
    blind: false,
    skills: [],
    capabilities: [],
    caresAbout: [],
    routines,
    tabs: { names: {} },
    limits: {
      maxTurns: 4,
      duckCallDepth: 0,
      turnTimeoutMs: 30_000,
      budgetUsd: 1,
      compaction: { reserveTokens: 0, keepRecentTokens: 0 },
    },
  })
}

/** A room holding the one duck, and the spec the task resolves it from (§3, §12). */
function seed(routines: Routine[]): DocumentWrite[] {
  return [
    {
      kind: "room",
      id: "room-1",
      body: { id: "room-1", name: "Hall", duckIds: ["dana"], fanOutPerSave: 1 },
    },
    { kind: "duck-spec", id: "dana", body: duckSpec(routines) },
  ]
}

/** The plugin's own key-value, in memory for a test: the host's `StatePort` (§2, §5). */
function fakeState(): StatePort {
  const held = new Map<string, unknown>()
  return {
    async get<T = unknown>(key: string) {
      return held.get(key) as T | undefined
    },
    async set(key: string, value: unknown) {
      // A JSON value, as the store keeps it, so nothing a caller holds leaks back out.
      held.set(key, JSON.parse(JSON.stringify(value)))
    },
    async delete(key: string) {
      held.delete(key)
    },
    async list<T = unknown>(prefix: string) {
      return [...held.keys()]
        .filter((key) => key.startsWith(prefix))
        .sort()
        .map((key) => ({ key, value: held.get(key) as T }))
    },
  }
}

/**
 * The host the task and the hook read: a reader over the seeded documents, a turn
 * port that records what it was asked to run, and the plugin's key-value. Every
 * other service is out of this plugin's reach, so the fake is the ports it earned
 * (§2).
 */
function fakeHost(
  seedWrites: DocumentWrite[],
  state: StatePort = fakeState(),
): { services: CoreServices; turns: DuckInput[]; state: StatePort } {
  const stored = new Map<string, StoredDocument>(
    seedWrites.map((write) => [
      `${write.kind}/${write.id}`,
      { kind: write.kind, id: write.id, version: 1, body: write.body },
    ]),
  )

  const reader: EngineReader = {
    async entries() {
      return []
    },
    async live() {
      return { text: "", calls: [], running: false }
    },
    async pending() {
      return []
    },
    async idle() {},
    async document(kind, id) {
      return stored.get(`${kind}/${id}`)
    },
    async documents(kind) {
      return { items: [...stored.values()].filter((document) => document.kind === kind) }
    },
  }

  const turns: DuckInput[] = []
  const services = {
    ids: {
      drivers: [],
      tools: [],
      capabilities: [],
      ducks: ["dana"],
      renderers: [],
      tabTypes: [],
      triggers: ["schedule"],
      promptSections: [],
      saveTargets: [],
      marketSources: [],
      hooks: ["app.opened"],
      tasks: ["schedule"],
    },
    engine: { reader },
    state,
    turns: {
      async run(input: DuckInput) {
        turns.push(input)
        return []
      },
    },
  } as unknown as CoreServices

  return { services, turns, state }
}

interface Entry {
  at: number
  fire: () => void
  cancelled: boolean
}

interface DrivenClock {
  now: () => number
  timers: ScheduleTimers
  /** Move the clock without letting a timer run, the way a sleeping machine does. */
  sleep(ms: number): void
  /** Move the clock and run every check that comes due on the way. */
  advance(ms: number): Promise<void>
}

/**
 * The clock and the timers the task is handed (§5), so a test can walk a day of
 * windows in a millisecond instead of waiting for one. `advance` fires checks in
 * due order and lets each one's async work settle before it looks for the next,
 * which is the order the event loop would have used.
 */
function drivenClock(startMs: number): DrivenClock {
  let current = startMs
  const pending: Entry[] = []

  const timers: ScheduleTimers = {
    after(delayMs, callback) {
      const entry: Entry = { at: current + delayMs, fire: callback, cancelled: false }
      pending.push(entry)
      return () => {
        entry.cancelled = true
      }
    },
  }

  const advance = async (ms: number): Promise<void> => {
    const target = current + ms
    for (;;) {
      // Microtasks only: a fired check resolves its turn and arms its next
      // window within a few hops, so the drain is the same work whatever the
      // machine is doing and nothing here waits on a clock.
      for (let hop = 0; hop < 32; hop += 1) await Promise.resolve()
      let soonest: Entry | undefined
      for (const entry of pending) {
        if (entry.cancelled || entry.at > target) continue
        if (soonest === undefined || entry.at < soonest.at) soonest = entry
      }
      if (soonest === undefined) break
      pending.splice(pending.indexOf(soonest), 1)
      current = Math.max(current, soonest.at)
      soonest.fire()
    }
    current = Math.max(current, target)
  }

  return {
    now: () => current,
    timers,
    sleep(ms) {
      current += ms
    },
    advance,
  }
}

/** The one routine each case schedules; `every` is what the case is about. */
function tidyRoutine(every: string): Routine {
  return {
    id: "tidy",
    name: "Morning brief",
    instruction: "Keep the hall tidy.",
    on: { kind: "schedule", every },
  }
}

afterEach(() => {
  // The last-fired map outlives one test on purpose, so it is cleared by hand.
  lastFired.clear()
})

describe("the schedule task", () => {
  test("a gap fires one turn per window, no more and no fewer", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers }).start(host.services, host.state)
    try {
      // Four minutes in, the first window has not come: nothing runs.
      await clock.advance(4 * MINUTE)
      expect(host.turns).toHaveLength(0)

      // Fifteen minutes is three windows at five minutes each — three turns,
      // not one per timer tick and not one per elapsed quarter hour.
      await clock.advance(11 * MINUTE)
      expect(host.turns).toHaveLength(3)

      // The off-window minute is a minute, not a window.
      await clock.advance(1 * MINUTE)
      expect(host.turns).toHaveLength(3)

      await clock.advance(4 * MINUTE)
      expect(host.turns).toHaveLength(4)

      expect(host.turns[0]).toMatchObject({
        roomId: "room-1",
        conversationId: "room-1#dana",
        instruction: "Keep the hall tidy.",
        blind: false,
      })
    } finally {
      disarm()
    }
  })

  test("a disarmed task fires nothing more", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers }).start(host.services, host.state)
    await clock.advance(5 * MINUTE)
    expect(host.turns).toHaveLength(1)

    disarm()
    await clock.advance(30 * MINUTE)
    expect(host.turns).toHaveLength(1)
  })

  test("a routine whose schedule cannot be read arms nothing", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("10s")]))

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers }).start(host.services, host.state)
    try {
      await clock.advance(30 * MINUTE)
      expect(host.turns).toHaveLength(0)
    } finally {
      disarm()
    }
  })
})

describe("what a failure costs (F16)", () => {
  /** A store that takes reads but refuses every write, as a full or read-only one would. */
  function refusingState(): StatePort {
    const held = fakeState()
    return {
      ...held,
      async set() {
        throw new Error("the store refused the write")
      },
    }
  }

  test("a stamp the store refuses is lost silently, and the window still counts (F16)", async () => {
    const key = "room-1/dana/0"
    const refused = refusingState()

    // No throw, no report: the process keeps the window, the next start forgets it.
    await recordFired(refused, key, 1_000)

    expect(lastFired.get(key)).toBe(1_000)
    expect(await refused.list("fired/")).toHaveLength(0)

    const host = fakeHost(seed([tidyRoutine("5m")]), fakeState())
    await hydrateStamps(host.state)
    expect(lastFired.get(key)).toBe(1_000)
  })

  test("a stored stamp that is not a number is skipped, and arms nothing (F16)", async () => {
    const state = fakeState()
    await state.set("fired/room-1/dana/0", "not a stamp")

    await hydrateStamps(state)

    expect(lastFired.has("room-1/dana/0")).toBe(false)
  })

  test("a turn that throws still owes the next window, and says nothing about the failure (F16)", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    host.services.turns.run = async () => {
      throw new Error("the engine could not run the turn")
    }

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers }).start(
      host.services,
      host.state,
    )
    try {
      // Ten minutes is two windows; the first turn threw and the second ran anyway,
      // and nothing the task holds names the failure.
      await clock.advance(10 * MINUTE)
      expect(lastFired.get("room-1/dana/0")).toBe(new Date(2026, 0, 5, 9, 10, 0).getTime())
    } finally {
      disarm()
    }
  })
})

describe("the map that outlives a task (F22)", () => {
  test("a second task over a store that never saw the window skips it anyway (F22)", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const first = fakeHost(seed([tidyRoutine("5m")]), fakeState())
    const second = fakeHost(seed([tidyRoutine("5m")]), fakeState())

    const disarmFirst = createScheduleTask({ now: clock.now, timers: clock.timers }).start(
      first.services,
      first.state,
    )
    // Started beside the first, over a store of its own that holds no stamp.
    const disarmSecond = createScheduleTask({ now: clock.now, timers: clock.timers }).start(
      second.services,
      second.state,
    )
    try {
      await clock.advance(5 * MINUTE)

      // The map is one map for the process, not one per task or per store: the
      // window the first task fired in memory is covered for the second too.
      expect(first.turns).toHaveLength(1)
      expect(second.turns).toHaveLength(0)
      expect(await second.state.list("fired/")).toHaveLength(0)
    } finally {
      disarmFirst()
      disarmSecond()
    }
  })
})

describe("the app.opened hook", () => {
  test("two windows slept through wake the duck once, not twice", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 12, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    const hook = appOpenedHook(host.services, clock.now)

    // Twelve minutes closed is two windows at five minutes, and still one wake.
    const answer = await hook.handler(
      { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 12 * MINUTE },
      emptyDraft("app.opened"),
    )
    expect(answer?.wake).toHaveLength(1)
    expect(answer?.wake?.[0]?.duckId).toBe("dana")
    expect(answer?.wake?.[0]?.input).toContain("Morning brief")

    // The same app.opened again — a second window opened — finds the window
    // covered by the wake it already asked for.
    const again = await hook.handler(
      { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 2 * MINUTE },
      emptyDraft("app.opened"),
    )
    expect(again).toBeUndefined()
  })

  test("a window the armed task is about to fire is not fired twice", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    const hook = appOpenedHook(host.services, clock.now)

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers }).start(host.services, host.state)
    try {
      // The machine slept past the window the timer was armed for: the clock
      // moved, the timer did not run.
      clock.sleep(6 * MINUTE)
      const answer = await hook.handler(
        { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 20 * MINUTE },
        emptyDraft("app.opened"),
      )
      expect(answer?.wake).toHaveLength(1)

      // The overdue check still comes back, and finds its window covered.
      await clock.advance(0)
      expect(host.turns).toHaveLength(0)
    } finally {
      disarm()
    }
  })

  test("a restart reads its stamps back, so a window the last run fired wakes nobody", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))

    const first = createScheduleTask({ now: clock.now, timers: clock.timers }).start(host.services, host.state)
    await clock.advance(5 * MINUTE)
    expect(host.turns).toHaveLength(1)
    first()

    // The process ended: the map is gone, and only the store still knows the
    // 09:05 window ran. The restart is at 09:07 with the app having been closed
    // for half an hour — without the stamp that window would be woken again.
    lastFired.clear()
    const second = createScheduleTask({ now: clock.now, timers: clock.timers }).start(host.services, host.state)
    try {
      await clock.advance(0)
      clock.sleep(2 * MINUTE)
      const hook = appOpenedHook(host.services, clock.now)
      const answer = await hook.handler(
        { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 30 * MINUTE },
        emptyDraft("app.opened"),
      )

      expect(lastFired.get("room-1/dana/0")).toBe(new Date(2026, 0, 5, 9, 5, 0).getTime())
      expect(answer).toBeUndefined()
    } finally {
      second()
    }
  })

  test("an app opened inside its window wakes nobody", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 12, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    const hook = appOpenedHook(host.services, clock.now)

    const answer = await hook.handler(
      { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: MINUTE },
      emptyDraft("app.opened"),
    )
    expect(answer).toBeUndefined()
  })
})

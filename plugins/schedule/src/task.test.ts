import { describe, expect, test } from "bun:test"

import {
  DuckSpecSchema,
  emptyDraft,
  type CoreServices,
  type DocumentWrite,
  type DuckInput,
  type DuckSpec,
  type EngineReader,
  type LogEntry,
  type LogLevel,
  type LogPort,
  type Routine,
  type StatePort,
  type StoredDocument,
} from "@duck/contracts"

import { appOpenedHook } from "./index"
import { createFiredClaims, createScheduleTask, lastFiredAt, scheduledRoutines, type ScheduleTimers } from "./task"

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

/** One line the plugin wrote, without the scope and clock the host adds (§11). */
type LogLine = Omit<LogEntry, "scope" | "at">

/** The plugin's log as the host scopes it, keeping the lines a case reads back (§11). */
function recordedLog(): { port: LogPort; lines: LogLine[] } {
  const lines: LogLine[] = []
  const write =
    (level: LogLevel) =>
    (message: string, data?: Record<string, unknown>): void => {
      lines.push({ level, message, ...(data === undefined ? {} : { data }) })
    }
  return {
    port: { debug: write("debug"), info: write("info"), warn: write("warn"), error: write("error") },
    lines,
  }
}

/**
 * The host the task and the hook read: a reader over the seeded documents, a turn
 * port that records what it was asked to run, the plugin's key-value and its log.
 * Every other service is out of this plugin's reach, so the fake is the ports it
 * earned (§2).
 */
function fakeHost(
  seedWrites: DocumentWrite[],
  state: StatePort = fakeState(),
  log: { port: LogPort; lines: LogLine[] } = recordedLog(),
): { services: CoreServices; turns: DuckInput[]; log: LogLine[]; state: StatePort } {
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
    async diagnostics() {
      return { running: false, nestedCalls: 0, compactions: 0 }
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
    log: log.port,
    turns: {
      async run(input: DuckInput) {
        turns.push(input)
        return []
      },
    },
  } as unknown as CoreServices

  return { services, turns, log: log.lines, state }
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

/**
 * The plugin's store with its reads held on a gate the test opens: it is how the hook
 * and the timer are made to ask "is this window covered" before either can answer,
 * which is the instant the two branches race (§5).
 */
function gatedState(): { state: StatePort; hold: () => void; open: () => void } {
  const held = fakeState()
  let gate = Promise.withResolvers<void>()
  gate.resolve()
  return {
    state: {
      async get<T = unknown>(key: string) {
        await gate.promise
        return held.get<T>(key)
      },
      set: (key, value) => held.set(key, value),
      delete: (key) => held.delete(key),
      list: (prefix) => held.list(prefix),
    },
    hold() {
      gate = Promise.withResolvers<void>()
    },
    open() {
      gate.resolve()
    },
  }
}


describe("the schedule task", () => {
  test("a gap fires one turn per window, no more and no fewer", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers, claims: createFiredClaims() }).start(host.services, host.state)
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

  test("a duck with a channel and a direct message fires in the channel alone", async () => {
    const host = fakeHost([
      ...seed([tidyRoutine("5m")]),
      {
        kind: "room",
        id: "room-2",
        body: { id: "room-2", kind: "direct", name: "Dana", duckIds: ["dana"], fanOutPerSave: 1 },
      },
    ])

    expect((await scheduledRoutines(host.services)).map((plan) => plan.roomId)).toEqual(["room-1"])
  })

  test("a disarmed task fires nothing more", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers, claims: createFiredClaims() }).start(host.services, host.state)
    await clock.advance(5 * MINUTE)
    expect(host.turns).toHaveLength(1)

    disarm()
    await clock.advance(30 * MINUTE)
    expect(host.turns).toHaveLength(1)
  })

  test("a routine whose schedule cannot be read arms nothing", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("10s")]))

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers, claims: createFiredClaims() }).start(host.services, host.state)
    try {
      await clock.advance(30 * MINUTE)
      expect(host.turns).toHaveLength(0)
    } finally {
      disarm()
    }
  })

  test("a second core's windows are its own, whatever another core has fired", async () => {
    const late = drivenClock(new Date(2026, 0, 5, 12, 0, 0).getTime())
    const lateHost = fakeHost(seed([tidyRoutine("5m")]))
    const lateTask = createScheduleTask({ now: late.now, timers: late.timers, claims: createFiredClaims() }).start(
      lateHost.services,
      lateHost.state,
    )
    try {
      await late.advance(5 * MINUTE)
      expect(lateHost.turns).toHaveLength(1)
    } finally {
      lateTask()
    }

    // Another core, at 09:00, has fired nothing and its store is empty: the
    // 09:00–09:05 window is its own to fire, whatever a sibling core stamped.
    const early = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const earlyHost = fakeHost(seed([tidyRoutine("5m")]))
    const earlyTask = createScheduleTask({ now: early.now, timers: early.timers, claims: createFiredClaims() }).start(
      earlyHost.services,
      earlyHost.state,
    )
    try {
      await early.advance(5 * MINUTE)
      expect(earlyHost.turns).toHaveLength(1)
    } finally {
      earlyTask()
    }
  })
})

describe("a turn that fails", () => {
  test("costs the window its turn, and the next window still fires", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    let fired = 0
    host.services.turns.run = async () => {
      fired += 1
      throw new Error("the engine could not run the turn")
    }

    const disarm = createScheduleTask({
      now: clock.now,
      timers: clock.timers,
      claims: createFiredClaims(),
    }).start(host.services, host.state)
    try {
      // Ten minutes is two windows. The first turn threw, and the second window is
      // owed anyway: a routine that a single bad turn could end is not a routine.
      await clock.advance(10 * MINUTE)
      expect(fired).toBe(2)
    } finally {
      disarm()
    }
  })

  test("leaves a line in the log naming the routine and the window", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    host.services.turns.run = async () => {
      throw new Error("the engine could not run the turn")
    }

    const disarm = createScheduleTask({
      now: clock.now,
      timers: clock.timers,
      claims: createFiredClaims(),
    }).start(host.services, host.state)
    try {
      await clock.advance(10 * MINUTE)

      expect(host.log).toEqual([
        {
          level: "error",
          message: "a scheduled turn failed",
          data: {
            key: "room-1/dana/0",
            due: new Date(2026, 0, 5, 9, 5, 0).getTime(),
            roomId: "room-1",
            duckId: "dana",
            error: "the engine could not run the turn",
          },
        },
        {
          level: "error",
          message: "a scheduled turn failed",
          data: {
            key: "room-1/dana/0",
            due: new Date(2026, 0, 5, 9, 10, 0).getTime(),
            roomId: "room-1",
            duckId: "dana",
            error: "the engine could not run the turn",
          },
        },
      ])
    } finally {
      disarm()
    }
  })
})

describe("a store that refuses a stamp", () => {
  test("the window still fires, and the refusal is logged with its key", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]), {
      ...fakeState(),
      async set() {
        throw new Error("the store is read-only")
      },
    })

    const disarm = createScheduleTask({
      now: clock.now,
      timers: clock.timers,
      claims: createFiredClaims(),
    }).start(host.services, host.state)
    try {
      await clock.advance(5 * MINUTE)

      expect(host.turns).toHaveLength(1)
      expect(host.log).toEqual([
        {
          level: "warn",
          message: "the store refused a fired window's stamp",
          data: {
            key: "room-1/dana/0",
            due: new Date(2026, 0, 5, 9, 5, 0).getTime(),
            error: "the store is read-only",
          },
        },
      ])
    } finally {
      disarm()
    }
  })
})

describe("the app.opened hook", () => {
  test("two windows slept through wake the duck once, not twice", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 12, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    const hook = appOpenedHook(host.services, clock.now, createFiredClaims())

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
    // One map, as the registration hands it: the hook and the task are two branches
    // over the same windows (§5).
    const claims = createFiredClaims()
    const hook = appOpenedHook(host.services, clock.now, claims)

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers, claims }).start(
      host.services,
      host.state,
    )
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

  test("a stamp the store refuses is logged with the window it lost", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 12, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]), {
      ...fakeState(),
      async set() {
        throw new Error("the store is read-only")
      },
    })
    const hook = appOpenedHook(host.services, clock.now, createFiredClaims())

    // Twelve minutes closed still owes the duck one wake, whether or not the store
    // keeps the stamp that says the window ran (§3).
    const answer = await hook.handler(
      { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 12 * MINUTE },
      emptyDraft("app.opened"),
    )
    expect(answer?.wake).toHaveLength(1)
    expect(host.log).toHaveLength(1)
    expect(host.log[0]).toMatchObject({
      level: "warn",
      message: "the store refused a missed window's stamp",
      data: { key: "room-1/dana/0", window: 1767614280000, error: "the store is read-only" },
    })
  })

  test("a restart reads its stamps back, so a window the last run fired wakes nobody", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))

    const first = createScheduleTask({ now: clock.now, timers: clock.timers, claims: createFiredClaims() }).start(host.services, host.state)
    await clock.advance(5 * MINUTE)
    expect(host.turns).toHaveLength(1)
    first()

    // The process ended: nothing in memory survives, and only the store still
    // knows the 09:05 window ran. The restart is at 09:07 with the app having
    // been closed for half an hour — without the stamp that window would be
    // woken again.
    const restarted = createFiredClaims()
    const second = createScheduleTask({ now: clock.now, timers: clock.timers, claims: restarted }).start(
      host.services,
      host.state,
    )
    try {
      await clock.advance(0)
      clock.sleep(2 * MINUTE)
      const hook = appOpenedHook(host.services, clock.now, restarted)
      const answer = await hook.handler(
        { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 30 * MINUTE },
        emptyDraft("app.opened"),
      )

      expect(await lastFiredAt(host.state, "room-1/dana/0")).toBe(new Date(2026, 0, 5, 9, 5, 0).getTime())
      expect(answer).toBeUndefined()
    } finally {
      second()
    }
  })

  test("an app opened inside its window wakes nobody", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 12, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    const hook = appOpenedHook(host.services, clock.now, createFiredClaims())

    const answer = await hook.handler(
      { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: MINUTE },
      emptyDraft("app.opened"),
    )
    expect(answer).toBeUndefined()
  })

  test("a window the hook and the timer come due for together fires once", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const store = gatedState()
    const host = fakeHost(seed([tidyRoutine("5m")]), store.state)

    const claims = createFiredClaims()
    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers, claims }).start(
      host.services,
      host.state,
    )
    try {
      // The 09:05 window runs, and the task arms the next check for 09:10.
      await clock.advance(5 * MINUTE)
      expect(host.turns).toHaveLength(1)

      // The machine slept past 09:10: the clock moved and the check did not run. Reads
      // are held from here, so both branches read the store before either writes it.
      store.hold()
      clock.sleep(5 * MINUTE)
      const answering = appOpenedHook(host.services, clock.now, claims).handler(
        { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 20 * MINUTE },
        emptyDraft("app.opened"),
      )
      await clock.advance(0)
      store.open()
      const answer = await answering
      await clock.advance(0)

      // One window, one branch: either the turn ran or the wake was asked for.
      const fired = host.turns.length - 1 + (answer === undefined ? 0 : 1)
      expect(fired).toBe(1)
    } finally {
      disarm()
    }
  })

  test("a wake one second before a window leaves that window and the grid alone", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]))
    const claims = createFiredClaims()
    const ran: number[] = []
    host.services.turns.run = async (input: DuckInput) => {
      ran.push(clock.now())
      host.turns.push(input)
      return []
    }

    const disarm = createScheduleTask({ now: clock.now, timers: clock.timers, claims }).start(
      host.services,
      host.state,
    )
    try {
      // The check for 09:05 is armed, and the app is opened one second short of it.
      await clock.advance(0)
      clock.sleep(4 * MINUTE + 59_000)
      const answer = await appOpenedHook(host.services, clock.now, claims).handler(
        { cursor: { roomId: "room-1", files: {}, at: 0 }, awayMs: 10 * MINUTE },
        emptyDraft("app.opened"),
      )
      expect(answer?.wake).toHaveLength(1)

      // The window the wake came just before still fires, and the next one is on its own
      // grid: 09:10, not a whole period counted from the wake (§3, §5).
      await clock.advance(10 * MINUTE)
      const nine = new Date(2026, 0, 5, 9, 5, 0).getTime()
      expect(ran).toEqual([nine, nine + 5 * MINUTE])
    } finally {
      disarm()
    }
  })

  test("a store that refuses the stamp keeps the windows coming", async () => {
    const clock = drivenClock(new Date(2026, 0, 5, 9, 0, 0).getTime())
    const host = fakeHost(seed([tidyRoutine("5m")]), {
      ...fakeState(),
      async set() {
        throw new Error("the store refused the stamp")
      },
    })

    const disarm = createScheduleTask({
      now: clock.now,
      timers: clock.timers,
      claims: createFiredClaims(),
    }).start(host.services, host.state)
    try {
      // Two windows, two turns: a stamp that cannot be written is not a window given up,
      // and no rejection is left for nobody to handle (§5).
      await clock.advance(10 * MINUTE)
      expect(host.turns).toHaveLength(2)
    } finally {
      disarm()
    }
  })
})

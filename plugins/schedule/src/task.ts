import {
  DuckSpecSchema,
  isChannel,
  RoomSchema,
  type CoreServices,
  type DuckSpec,
  type Routine,
  type StatePort,
  type TaskDefinition,
} from "@duck/contracts"

import { nextDue, parseEvery, type Every } from "./schedule"

/** The store prefix every stamp lives under, so the plugin lists its own family (§5). */
const STAMP_PREFIX = "fired/"

/**
 * The window one routine last covered, read from the store: the map's copy outlives
 * the map only as far as the store does, and the store is one core's own (§5).
 */
export async function lastFiredAt(state: StatePort, key: string): Promise<number | undefined> {
  const stored = await state.get<number>(`${STAMP_PREFIX}${key}`)
  return typeof stored === "number" && Number.isFinite(stored) ? stored : undefined
}

/** A routine's place in the store: its room, its duck and its index in the spec (§5). */
export function routineKey(roomId: string, duckId: string, routineIndex: number): string {
  return `${roomId}/${duckId}/${routineIndex}`
}

/**
 * Records one firing in the store before the turn runs, so a slow turn cannot
 * make the next check fire the same window twice, and a restart does not forget
 * it. A store that refuses the write costs durability, not the window: the
 * caller catches it, because the window did fire (§5).
 */
export async function recordFired(state: StatePort, key: string, at: number): Promise<void> {
  await state.set(`${STAMP_PREFIX}${key}`, at)
}

/**
 * The timer seam, so a test drives the clock instead of waiting for it (§5):
 * `after` arms one check and answers the function that calls it off, which is
 * all a disarm needs and keeps the platform's handle on this side of the seam.
 */
export interface ScheduleTimers {
  after(delayMs: number, callback: () => void): () => void
}

/** The real seam: the process's own timers. */
const eventLoop: ScheduleTimers = {
  after(delayMs, callback) {
    const handle = setTimeout(callback, delayMs)
    return () => clearTimeout(handle)
  },
}

/** One routine this plugin has to fire, resolved against its room and duck (§3, §5). */
export interface ScheduledRoutine {
  /** The key its stamp lives under in the store; one routine has one firing schedule. */
  key: string
  roomId: string
  duck: DuckSpec
  routine: Routine
  every: Every
}

/**
 * Every routine in the engine whose trigger is a schedule (§3), one entry per
 * channel and duck. A direct message is skipped, or opening one would fire every
 * schedule a second time. A document the contract cannot read is skipped rather
 * than armed: a half-read spec is not a promise that anything should fire.
 */
export async function scheduledRoutines(services: CoreServices): Promise<ScheduledRoutine[]> {
  const rooms = await services.engine.reader.documents("room")
  const specs = new Map<string, DuckSpec | undefined>()
  const planned = new Map<string, ScheduledRoutine>()

  for (const document of rooms.items) {
    const room = RoomSchema.safeParse(document.body)
    if (!room.success || !isChannel(room.data)) continue

    for (const duckId of room.data.duckIds) {
      if (!specs.has(duckId)) specs.set(duckId, await readDuck(services, duckId))
      const duck = specs.get(duckId)
      if (duck === undefined) continue

      for (const [index, routine] of duck.routines.entries()) {
        const every = scheduled(routine)
        if (every === undefined) continue
        const key = routineKey(room.data.id, duckId, index)
        planned.set(key, { key, roomId: room.data.id, duck, routine, every })
      }
    }
  }

  return [...planned.values()]
}

/** One duck's spec as the engine holds it (§12). */
async function readDuck(services: CoreServices, duckId: string): Promise<DuckSpec | undefined> {
  const stored = await services.engine.reader.document("duck-spec", duckId)
  if (stored === undefined) return undefined
  const spec = DuckSpecSchema.safeParse(stored.body)
  return spec.success ? spec.data : undefined
}

/** A routine's schedule, or nothing when its trigger is not one this plugin reads (§3). */
function scheduled(routine: Routine): Every | undefined {
  const on = routine.on
  if (on.kind !== "schedule" || !("every" in on)) return undefined
  const every = parseEvery(on.every)
  return "error" in every ? undefined : every
}

/**
 * A duck's history in a room, as the engine names it (§5). The contract exports
 * no builder for it — the core mints the same shape — so the shape is repeated
 * here rather than reached for across the plugin boundary (§2).
 */
function conversationFor(roomId: string, duckId: string): string {
  return `${roomId}#${duckId}`
}

/**
 * The one owner of a window claim (§3, §5): the map the task and the `app.opened`
 * hook both read and write, created once per plugin registration so each core has
 * its own windows. A claim is taken in one synchronous step, so two branches that
 * come due for the same window cannot both win it. The store is the copy that
 * outlives the process once plugin state is persisted; today it is an in-memory
 * map per core, so the map is read from it once and written after a claim.
 */
export interface FiredClaims {
  /**
   * Fills the map from the store, once: a second caller waits on the first read
   * rather than reading again. A read that fails leaves the map as it was and the
   * next caller asks again (§2, §5).
   */
  load(state: StatePort, plans: readonly ScheduledRoutine[]): Promise<void>

  /** The window a routine last covered, as this core knows it; `undefined` for never. */
  covered(key: string): number | undefined

  /**
   * Claims the window whose boundary is `window`: `true` when this branch won it,
   * `false` when a branch already covered it. The claim is the boundary rather than
   * the instant it was taken, so the next check counts from the window's own grid
   * (§3, §5), and the check and the stamp happen before any await, so no second
   * branch can slip between them.
   */
  take(plan: ScheduledRoutine, window: number): boolean
}

/** One claim map per registration, so one core's firing never covers another's (§5). */
export function createFiredClaims(): FiredClaims {
  const fired = new Map<string, number>()
  let loaded: Promise<void> | undefined

  const fill = async (state: StatePort, plans: readonly ScheduledRoutine[]): Promise<void> => {
    for (const plan of plans) {
      const at = await lastFiredAt(state, plan.key)
      if (at !== undefined) fired.set(plan.key, at)
    }
  }

  return {
    load(state, plans) {
      loaded ??= fill(state, plans).catch((error: unknown) => {
        // A store that cannot be read leaves nothing claimed, and the next caller reads again.
        loaded = undefined
        throw error
      })
      return loaded
    },
    covered(key) {
      return fired.get(key)
    },
    take(plan, window) {
      const covered = fired.get(plan.key)
      if (covered !== undefined && covered >= window) return false
      fired.set(plan.key, window)
      return true
    },
  }
}

/** What a schedule needs to run, with the clock and the timers injectable for tests (§5). */
export interface ScheduleTaskOptions {
  now: () => number
  /** The event loop unless a test drives the clock itself. */
  timers?: ScheduleTimers
  /** The windows this core has fired; the registration's own, shared with the hook (§5). */
  claims: FiredClaims
}

/**
 * The `schedule` task (§5): one timer per due routine, each firing its turn when
 * its window comes due and then asking for the next window. It holds no queue,
 * so a machine that slept fires once on waking rather than once per window.
 */
export function createScheduleTask(options: ScheduleTaskOptions): TaskDefinition {
  const clock = options.now
  const timers = options.timers ?? eventLoop
  const claims = options.claims

  return {
    id: "schedule",
    start(services: CoreServices, state: StatePort): () => void {
      let stopped = false
      const armed = new Set<() => void>()

      const disarm = (): void => {
        stopped = true
        for (const cancel of armed) cancel()
        armed.clear()
      }

      /** Arms one check for the window `due`, counted from `from` (§5). */
      const check = (plan: ScheduledRoutine, from: number, due: number): void => {
        if (stopped) return
        let cancel = (): void => {}
        cancel = timers.after(Math.max(0, due - clock()), () => {
          armed.delete(cancel)
          void settle(plan, from, due)
        })
        armed.add(cancel)
      }

      /** Arms one routine's next window, `from` being the instant it is caught up to (§3). */
      const arm = (plan: ScheduledRoutine, from: number): void => {
        // A cron expression can name an instant that never comes (31 February);
        // such a routine has no next check rather than a check every second.
        const due = nextDue(plan.every, from)
        if (due !== undefined) check(plan, from, due)
      }

      /** One check: fire the window that went by, then arm the one after it (§5). */
      const settle = async (plan: ScheduledRoutine, from: number, due: number): Promise<void> => {
        if (stopped) return
        const now = clock()
        // A timer that came back early keeps its window: re-arming from the
        // clock would walk an interval schedule forward on every rounding (§5).
        if (now < due) {
          check(plan, from, due)
          return
        }

        // The claim is taken before anything is awaited, so a window the
        // `app.opened` hook came due for at this instant is fired by one branch
        // rather than both (§3, §5).
        if (!claims.take(plan, due)) {
          // A branch already covered it; the next check counts from its claim.
          arm(plan, claims.covered(plan.key) ?? due)
          return
        }

        // The window is recorded before the turn runs, so a slow turn cannot make
        // the next check fire the same window a second time, and what is stamped
        // is the boundary rather than the moment the check came back (§5). A store
        // that refuses the write costs durability only — the window did fire and the
        // next one is armed — but the loss is the plugin's to report (§2, §11).
        try {
          await recordFired(state, plan.key, due)
        } catch (error) {
          services.log.warn("the store refused a fired window's stamp", {
            key: plan.key,
            due,
            error: error instanceof Error ? error.message : String(error),
          })
        }
        try {
          await services.turns.run({
            spec: plan.duck,
            roomId: plan.roomId,
            conversationId: conversationFor(plan.roomId, plan.duck.id),
            instruction: plan.routine.instruction,
            digest: "",
            pictures: [],
            blind: plan.duck.blind,
          })
        } catch (error) {
          // The engine records the failed turn; the timer still owes the next window,
          // so the failure is reported and the check goes on (§5, §11).
          services.log.error("a scheduled turn failed", {
            key: plan.key,
            due,
            roomId: plan.roomId,
            duckId: plan.duck.id,
            error: error instanceof Error ? error.message : String(error),
          })
        }
        arm(plan, due)
      }

      const armAll = async (): Promise<void> => {
        const plans = await scheduledRoutines(services)
        await claims.load(state, plans)
        for (const plan of plans) arm(plan, claims.covered(plan.key) ?? clock())
      }

      // `start` answers the disarm synchronously; the stamps and the engine are
      // read meanwhile, and the first check is armed once the store is in, so a
      // restart never fires a window the store says already ran (§2, §5).
      void armAll().catch((error: unknown) => {
        // A store or an engine that cannot be read leaves nothing to arm; the next
        // `app.opened` asks again, so the failure is reported rather than retried (§2, §11).
        services.log.error("the schedule could not be read, so nothing is armed", {
          error: error instanceof Error ? error.message : String(error),
        })
      })

      return disarm
    },
  }
}

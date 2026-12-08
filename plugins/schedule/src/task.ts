import {
  DuckSpecSchema,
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
 * The instant one routine last fired, read from the store the task is handed at
 * start. The store is the only copy: a map held beside it was shared by every
 * core in the process, so one core's firing covered another's window (§5).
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
 * it. A store that refuses the write costs durability, not the turn — the same
 * trade a failed turn makes below (§5).
 */
export async function recordFired(state: StatePort, key: string, at: number): Promise<void> {
  try {
    await state.set(`${STAMP_PREFIX}${key}`, at)
  } catch {
    // The plugin has no report channel, so a lost stamp is silent by design (§5).
  }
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
 * room and duck. A document the contract cannot read is skipped rather than
 * armed: a half-read spec is not a promise that anything should fire.
 */
export async function scheduledRoutines(services: CoreServices): Promise<ScheduledRoutine[]> {
  const rooms = await services.engine.reader.documents("room")
  const specs = new Map<string, DuckSpec | undefined>()
  const planned = new Map<string, ScheduledRoutine>()

  for (const document of rooms.items) {
    const room = RoomSchema.safeParse(document.body)
    if (!room.success) continue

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

/** What a schedule needs to run, with the clock and the timers injectable for tests (§5). */
export interface ScheduleTaskOptions {
  now: () => number
  /** The event loop unless a test drives the clock itself. */
  timers?: ScheduleTimers
}

/**
 * The `schedule` task (§5): one timer per due routine, each firing its turn when
 * its window comes due and then asking for the next window. It holds no queue,
 * so a machine that slept fires once on waking rather than once per window.
 */
export function createScheduleTask(options: ScheduleTaskOptions): TaskDefinition {
  const clock = options.now
  const timers = options.timers ?? eventLoop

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

      /** Arms one check for the window `due`, whichever path computed it (§5). */
      const check = (plan: ScheduledRoutine, due: number): void => {
        if (stopped) return
        let cancel = (): void => {}
        cancel = timers.after(Math.max(0, due - clock()), () => {
          armed.delete(cancel)
          void settle(plan, due)
        })
        armed.add(cancel)
      }

      /** Arms one routine's next window, `from` being the instant it is caught up to (§3). */
      const arm = (plan: ScheduledRoutine, from: number): void => {
        // A cron expression can name an instant that never comes (31 February);
        // such a routine has no next check rather than a check every second.
        const due = nextDue(plan.every, from)
        if (due !== undefined) check(plan, due)
      }

      /** One check: fire the window that went by, then arm the one after it (§5). */
      const settle = async (plan: ScheduledRoutine, due: number): Promise<void> => {
        if (stopped) return
        const now = clock()
        // A timer that came back early keeps its window: re-arming from the
        // clock would walk an interval schedule forward on every rounding (§5).
        if (now < due) {
          check(plan, due)
          return
        }

        // A window another branch already covered — the `app.opened` hook waking
        // for the sleep this timer slept through — is not fired again, so one
        // window is one turn however the app came back (§3, §5).
        const covered = await lastFiredAt(state, plan.key)
        if (covered !== undefined && covered >= due) {
          arm(plan, covered)
          return
        }

        // The instant is recorded before the turn runs, so a slow turn cannot
        // make the next check fire the same window a second time (§5).
        await recordFired(state, plan.key, now)
        try {
          await services.turns.run({
            spec: plan.duck,
            roomId: plan.roomId,
            conversationId: conversationFor(plan.roomId, plan.duck.id),
            instruction: plan.routine.instruction,
            digest: "",
            blind: plan.duck.blind,
          })
        } catch {
          // The engine records the failed turn; the timer still owes the next
          // window, and this task has no report channel of its own (§5).
        }
        arm(plan, now)
      }

      const armAll = async (): Promise<void> => {
        for (const plan of await scheduledRoutines(services)) {
          arm(plan, (await lastFiredAt(state, plan.key)) ?? clock())
        }
      }

      // `start` answers the disarm synchronously; the stamps and the engine are
      // read meanwhile, and the first check is armed once the store is in, so a
      // restart never fires a window the store says already ran (§2, §5).
      void armAll().catch(() => {
        // A store or an engine that cannot be read leaves nothing to arm; the
        // next `app.opened` asks again, so there is nothing to retry here (§2).
      })

      return disarm
    },
  }
}

import type { CoreServices, HookSubscription, PluginRegistrations } from "@duck/contracts"

import { lastDue } from "./schedule"
import {
  createFiredClaims,
  createScheduleTask,
  recordFired,
  scheduledRoutines,
  type FiredClaims,
  type ScheduledRoutine,
} from "./task"
import { scheduleTrigger } from "./trigger"

/**
 * The schedule plugin (§3, §5): the trigger kind a routine's `every` is read by,
 * the task that fires a window when it comes due, and the `app.opened` hook that
 * turns the windows a closed app slept through into one wake.
 */
export default function register(services: CoreServices): PluginRegistrations {
  // One claim map per registration, so each core owns its own windows and the task
  // and the hook cannot both fire the same one (§5).
  const claims = createFiredClaims()
  return {
    triggers: [scheduleTrigger],
    tasks: [createScheduleTask({ now: Date.now, claims })],
    hooks: [appOpenedHook(services, Date.now, claims)],
  }
}

/**
 * The `app.opened` member of the hook union (§2): the name the plugin answers,
 * so a caller holds it without narrowing every registration it is handed.
 */
export type AppOpenedHook = Extract<HookSubscription, { hook: "app.opened" }>

/**
 * The `app.opened` hook (§2, §3): a window that went by while the app was closed
 * has no timer to fire it, so the hook asks for the wake the app owes, one per
 * duck rather than one per window — the duck needs to know work went by, not to
 * count the windows it missed.
 *
 * It claims the window it wakes in the registration's claim map, which the armed
 * task reads too: the window the task is about to fire is then fired once, by
 * whichever branch came due first (§5).
 */
export function appOpenedHook(
  services: CoreServices,
  now: () => number,
  claims: FiredClaims,
): AppOpenedHook {
  return {
    hook: "app.opened",
    async handler(payload, _draft) {
      const at = now()
      // A window went by unobserved when one came due after the app was last open,
      // counted from the last window this core covered — or from the closure for a
      // core that never covered one. That boundary is the grid the armed task counts
      // from, so the claim is a boundary of the same grid and the windows after it
      // stay where the timer put them (§3, §5).
      const closedFrom = at - payload.awayMs
      const missed = new Map<string, ScheduledRoutine[]>()

      const plans = await scheduledRoutines(services)
      await claims.load(services.state, plans)
      for (const plan of plans) {
        const window = lastDue(plan.every, claims.covered(plan.key) ?? closedFrom, at)
        if (window === undefined) continue
        if (!claims.take(plan, window)) continue

        // A refused write costs durability only — the wake is owed whether or not
        // the store kept the window — but the loss is the plugin's to report (§3, §11).
        try {
          await recordFired(services.state, plan.key, window)
        } catch (error) {
          // Claimed in memory, so the task does not fire it again in this run.
          services.log.warn("the store refused a missed window's stamp", {
            key: plan.key,
            window,
            error: error instanceof Error ? error.message : String(error),
          })
        }
        const routines = missed.get(plan.duck.id)
        if (routines === undefined) missed.set(plan.duck.id, [plan])
        else routines.push(plan)
      }

      if (missed.size === 0) return undefined
      return {
        wake: [...missed].map(([duckId, routines]) => ({
          duckId,
          input: missedInput(routines),
        })),
      }
    },
  }
}

/** What a duck woken for a missed window is told: which routines went by (§3). */
function missedInput(routines: ScheduledRoutine[]): string {
  const names = routines.map((plan) => `"${plan.routine.name}"`).join(", ")
  return `The schedule ${routines.length === 1 ? "window" : "windows"} for ${names} went by while the app was closed. Run ${routines.length === 1 ? "it" : "them"} once now and say the window it covers.`
}

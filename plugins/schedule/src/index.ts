import type { CoreServices, HookSubscription, PluginRegistrations } from "@duck/contracts"

import { dueSince } from "./schedule"
import {
  createScheduleTask,
  lastFiredAt,
  recordFired,
  scheduledRoutines,
  type ScheduledRoutine,
} from "./task"
import { scheduleTrigger } from "./trigger"

/**
 * The schedule plugin (§3, §5): the trigger kind a routine's `every` is read by,
 * the task that fires a window when it comes due, and the `app.opened` hook that
 * turns the windows a closed app slept through into one wake.
 */
export default function register(services: CoreServices): PluginRegistrations {
  return {
    triggers: [scheduleTrigger],
    tasks: [createScheduleTask({ now: Date.now })],
    hooks: [appOpenedHook(services)],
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
 * It stamps the store for what it wakes: the task armed on load is about to
 * fire the same window, and the store is how the two branches tell each other
 * the window is covered (§5).
 */
export function appOpenedHook(
  services: CoreServices,
  now: () => number = Date.now,
): AppOpenedHook {
  return {
    hook: "app.opened",
    async handler(payload, _draft) {
      const at = now()
      // The windows that may have gone by are the ones after both the last turn
      // and the moment the app was last open, whichever came later (§3).
      const closedFrom = at - payload.awayMs
      const missed = new Map<string, ScheduledRoutine[]>()

      for (const plan of await scheduledRoutines(services)) {
        const covered = await lastFiredAt(services.state, plan.key)
        const from = covered === undefined ? closedFrom : Math.max(covered, closedFrom)
        if (!dueSince(plan.every, from, at)) continue

        await recordFired(services.state, plan.key, at)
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

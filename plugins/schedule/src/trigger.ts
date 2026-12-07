import type { TriggerKind } from "@duck/contracts"
import { z } from "zod"

import { parseEvery, type Every } from "./schedule"

/**
 * The config a schedule trigger owns: the schedule member of `TriggerSchema`
 * without its `kind`, since the registration's id is the kind (§3). A routine's
 * whole trigger also parses here — zod drops the keys this schema does not
 * name — so the sheet and a spec file can hand over either shape.
 */
const ScheduleConfigSchema = z.object({ every: z.string() })

/** A config read as a schedule, with the text it was written as and what it means (§3). */
type ScheduleConfig = { every: string } & Every

/**
 * One config, or the line saying why it is not a schedule. Both `validate` and
 * `describe` refuse through this, so the sheet shows the same sentence the file
 * would have failed on (§3).
 */
function readSchedule(config: unknown): ScheduleConfig {
  const parsed = ScheduleConfigSchema.safeParse(config)
  if (!parsed.success) throw new Error("a schedule needs an interval, such as \"5m\" or \"0 9 * * 1\"")

  const every = parsed.data.every.trim()
  const schedule = parseEvery(every)
  if ("error" in schedule) throw new Error(schedule.error)
  return { every, ...schedule }
}

/**
 * The `schedule` trigger kind (§3): an interval or a cron expression that wakes
 * a routine, described and validated in the units a duck's author wrote.
 */
export const scheduleTrigger: TriggerKind = {
  id: "schedule",
  validate(config: unknown): unknown {
    return { every: readSchedule(config).every }
  },
  describe(config: unknown): string {
    const schedule = readSchedule(config)
    return schedule.kind === "interval" ? `every ${schedule.every}` : `cron ${schedule.every}`
  },
}

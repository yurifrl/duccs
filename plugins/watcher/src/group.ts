import { SAVE_GROUP_CEILING_MS, SAVE_GROUP_QUIET_MS } from "@duck/contracts"

/**
 * One save = several file-system events (§4 step 3): an editor writes a temp
 * file, renames it, then rewrites it. Events for one file in one room form a
 * group; the group opens on its first event (the core writes the mark and the
 * running card then) and settles after `SAVE_GROUP_QUIET_MS` of quiet, or at
 * `SAVE_GROUP_CEILING_MS` after the first event if saves keep coming.
 */

/** The timers a grouping needs, injected so a test can drive the clock. */
export interface GroupTimers {
  set(delayMs: number, run: () => void): unknown
  clear(handle: unknown): void
}

const realTimers: GroupTimers = {
  set(delayMs, run) {
    return setTimeout(run, delayMs)
  },
  clear(handle) {
    clearTimeout(handle as number)
  },
}

export interface GroupHandlers {
  /** The group's first event: this is where the mark and the running card are written. */
  open(roomId: string, path: string, at: number): void
  /** The group closed; the latest bytes are what to read and diff. */
  settle(roomId: string, path: string, at: number): void
}

export interface Grouping {
  /** One file-system event, already narrowed to the rooms that watch it. */
  note(roomId: string, path: string, at: number): void
  /** Whether one file's save is still open, so its own card is still coming (§4). */
  pending(roomId: string, path: string): boolean
  /** Cancels every pending timer and never settles what was open. */
  dispose(): void
}

interface Group {
  roomId: string
  path: string
  quiet: unknown
  ceiling: unknown
}

export function createGrouping(handlers: GroupHandlers, timers: GroupTimers = realTimers): Grouping {
  const groups = new Map<string, Group>()

  const close = (key: string, at: number): void => {
    const group = groups.get(key)
    if (!group) return
    groups.delete(key)
    timers.clear(group.quiet)
    timers.clear(group.ceiling)
    handlers.settle(group.roomId, group.path, at)
  }

  return {
    note(roomId, path, at) {
      const key = `${roomId}\u0000${path}`
      const group = groups.get(key)
      if (group) {
        timers.clear(group.quiet)
        group.quiet = timers.set(SAVE_GROUP_QUIET_MS, () => close(key, at + SAVE_GROUP_QUIET_MS))
        return
      }
      const opened: Group = {
        roomId,
        path,
        quiet: timers.set(SAVE_GROUP_QUIET_MS, () => close(key, at + SAVE_GROUP_QUIET_MS)),
        ceiling: timers.set(SAVE_GROUP_CEILING_MS, () => close(key, at + SAVE_GROUP_CEILING_MS)),
      }
      groups.set(key, opened)
      handlers.open(roomId, path, at)
    },

    pending(roomId, path) {
      return groups.has(`${roomId}\u0000${path}`)
    },

    dispose() {
      for (const group of groups.values()) {
        timers.clear(group.quiet)
        timers.clear(group.ceiling)
      }
      groups.clear()
    },
  }
}

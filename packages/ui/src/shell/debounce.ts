/**
 * A clock the debounce can be driven by: the page's own timers, or a test's.
 */
export interface Timer {
  after(ms: number, run: () => void): unknown
  cancel(handle: unknown): void
}

/** The page's timers, which is what every caller but a test uses. */
export const systemTimer: Timer = {
  after: (ms, run) => setTimeout(run, ms),
  cancel: (handle) => {
    clearTimeout(handle as unknown as number)
  },
}

/**
 * A function that runs only after a pause: every call restarts the wait, so a burst of
 * keystrokes asks the core once, with the last text typed and never with the ones before
 * it (§7). `cancel` drops a call that is still waiting, which is what an unmount does.
 */
export interface Debounced<T> {
  (value: T): void
  cancel(): void
}

export function debounce<T>(
  waitMs: number,
  run: (value: T) => void,
  timer: Timer = systemTimer,
): Debounced<T> {
  let waiting: unknown = undefined

  const call = (value: T): void => {
    if (waiting !== undefined) timer.cancel(waiting)
    waiting = timer.after(waitMs, () => {
      waiting = undefined
      run(value)
    })
  }

  return Object.assign(call, {
    cancel(): void {
      if (waiting === undefined) return
      timer.cancel(waiting)
      waiting = undefined
    },
  })
}

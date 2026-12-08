import { describe, expect, test } from "bun:test"

import { debounce, type Timer } from "./debounce"

/** A clock the test drives: `flush` is the moment the wait runs out (§7). */
function manualTimer(): Timer & { flush: () => void; waiting: () => number } {
  const queued = new Map<number, () => void>()
  let next = 1
  return {
    after(_ms, run) {
      const handle = next
      next += 1
      queued.set(handle, run)
      return handle
    },
    cancel(handle) {
      queued.delete(handle as number)
    },
    waiting: () => queued.size,
    flush() {
      const runs = [...queued.values()]
      queued.clear()
      for (const run of runs) run()
    },
  }
}

describe("debounce", () => {
  test("a burst of calls runs once, with the last value (§7)", () => {
    const timer = manualTimer()
    const asked: string[] = []
    const search = debounce<string>(200, (value) => asked.push(value), timer)

    search("a")
    search("ab")
    search("abc")
    timer.flush()

    expect(asked).toEqual(["abc"])
  })

  test("a call after the quiet window is its own search (§7)", () => {
    const timer = manualTimer()
    const asked: string[] = []
    const search = debounce<string>(200, (value) => asked.push(value), timer)

    search("a")
    timer.flush()
    search("b")
    timer.flush()

    expect(asked).toEqual(["a", "b"])
  })

  test("cancel drops a call that is still waiting, which is what an unmount does (§7)", () => {
    const timer = manualTimer()
    const asked: string[] = []
    const search = debounce<string>(200, (value) => asked.push(value), timer)

    search("gone")
    search.cancel()

    expect(timer.waiting()).toBe(0)
    timer.flush()
    expect(asked).toEqual([])
  })
})

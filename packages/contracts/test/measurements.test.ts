import { expect, test } from "bun:test"
import { distribution } from "../src/measurements"

test("reports the nearest-rank percentile without mutating acquisition order", () => {
  const values = Array.from({ length: 100 }, (_, index) => 100 - index)
  expect(distribution(values)).toEqual({ samples: values, median: 50.5, p95: 95 })
  expect(values[0]).toBe(100)
  expect(distribution([9, 1, 3])).toEqual({ samples: [9, 1, 3], median: 3, p95: 9 })
})

test("missing or invalid measurements cannot satisfy a budget", () => {
  for (const input of [[], [Number.NaN], [Infinity], [-1]]) {
    expect(() => distribution(input)).toThrow()
  }
})

import { expect, test } from "bun:test"
import { createWorkerPool } from "./leases"

test("debug needs both workers and never borrows another window's lease", async () => {
  const pool = createWorkerPool()
  const { signal } = new AbortController()
  const a = await pool.acquire("a", "one", "debug", signal)
  const second = pool.acquire("a", "two", "debug", signal)
  const [b, c] = await Promise.all(["b", "c"].map((id) => pool.acquire(id, id, "debug", signal)))
  expect(pool.size()).toEqual({ active: 3, waiting: 1 })
  expect(() => pool.release("b", a)).toThrow()
  pool.release("a", a)
  pool.release("a", await second)
  pool.release("b", b!)
  pool.release("c", c!)
  expect(pool.size()).toEqual({ active: 0, waiting: 0 })
})

test("replacement, cancellation and detach leave no worker claims behind", async () => {
  const pool = createWorkerPool()
  const controller = new AbortController()
  const take = (id: string) => pool.acquire(id, id, "run", controller.signal)
  await Promise.all(Array.from({ length: 8 }, (_, i) => take(String(i))))
  const replaced = take("next")
  const waiting = take("next")
  await expect(replaced).rejects.toMatchObject({ code: "stale" })
  expect(pool.size()).toEqual({ active: 8, waiting: 1 })
  controller.abort()
  await expect(waiting).rejects.toMatchObject({ code: "cancelled" })
  for (let i = 0; i < 8; i++) pool.detach(String(i))
  expect(pool.size()).toEqual({ active: 0, waiting: 0 })
})

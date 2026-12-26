import { expect, test } from "bun:test"
import { waitFor } from "../testing"
import { createWriteOrder } from "./write-order"

test("overlapping writes wait for every key while unrelated writes proceed", async () => {
  const inTurn = createWriteOrder()
  const gate = Promise.withResolvers<void>()
  const order: string[] = []
  const first = inTurn(["file", "path"], async () => {
    order.push("first")
    await gate.promise
    throw new Error("write failed")
  })
  const reversed = inTurn(["path", "file", "path"], async () => order.push("second"))
  const alias = inTurn(["alias", "file"], async () => order.push("third"))
  const independent = inTurn(["other"], async () => order.push("independent"))
  try {
    await waitFor(() => order.includes("independent"), "a disjoint write")
    expect(order).toEqual(["first", "independent"])
  } finally {
    gate.resolve()
  }
  const [failure] = await Promise.allSettled([first, reversed, alias, independent])
  expect(failure).toEqual({ status: "rejected", reason: new Error("write failed") })
  expect(order).toEqual(["first", "independent", "second", "third"])
  await expect(inTurn(["file"], async () => 42)).resolves.toBe(42)
})

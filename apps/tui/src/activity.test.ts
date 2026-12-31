import { expect, test } from "bun:test"
import type { ReactionRecord } from "@duck/contracts"
import { activityPanel } from "./threads"

const reaction: ReactionRecord = {
  id: "first", roomId: "garden", duckId: "fern", why: "Mention", queue: "idle", status: "ok",
  hook: { drop: false, wake: [] }, tokens: 24, costUsd: 0.0123, timings: {}, at: 100,
}

test("activity is read-only, newest first, and drops foreign room records on every refresh", async () => {
  const other = { ...reaction, roomId: "other", id: "private", why: "Foreign details", at: 300 }
  let records: ReactionRecord[] = [
    reaction, other, { ...reaction, id: "second", duckId: "rose", at: 200, status: "error", why: "Routine" },
  ]
  const calls: unknown[] = []
  const panel = activityPanel({ async invoke(name, input) {
    calls.push([name, input])
    return { ok: true, payload: { records } }
  } }, reaction.roomId)
  const load = () => panel.load(new AbortController().signal)
  await load()
  const rows = panel.rows()
  expect(rows[0].text).toContain("rose")
  expect(rows[0].text).toContain("error")
  expect(rows[1].text).toContain("Routine")
  expect(rows[2].text).toContain("fern")
  expect(rows[3].text).toContain("Mention  ·  24 tokens  ·  $0.0123")
  expect(rows).toHaveLength(4)
  expect(rows.every(row => !row.select && !row.edit)).toBe(true)
  records = [other]
  await load()
  expect(panel.rows().map(row => row.text)).toEqual(["No reactions yet"])
  const read = ["reactions.list", { roomId: reaction.roomId }]
  expect(calls).toEqual([read, read])
})

import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  DiffBlockSchema,
  MARK_LATENCY_TARGET_MS,
  type CardSettle,
  type CoreServices,
  type StatePort,
} from "@duck/contracts"

import { createWatcherTask } from "./task"
import { createFakePort, type FakePort } from "./testing"

/**
 * The watcher against a real folder: the only way to prove the group, the read,
 * the diff and the card agree on what one save is. Each test writes the watch
 * lists the core would have, starts the task the way the host does, and drives
 * it through the core's port.
 */

const scratch: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "duck-watcher-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function start(port: FakePort): () => void {
  return createWatcherTask().start({ watch: port, tabs: { open: async (input: { type: string }) => ({ title: input.type }) } } as unknown as CoreServices, {} as unknown as StatePort)
}

type ChangeSettle = Extract<CardSettle, { kind: "change" }>

function cards(port: FakePort): ChangeSettle[] {
  return port.settled.filter((settle): settle is ChangeSettle => settle.kind === "change")
}

describe("the watcher task", () => {
  test("one save in a watched folder is one edit card, inside the mark budget", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    const port = createFakePort(dir)
    port.watchRoom("room", ["*.txt"])
    const stop = start(port)

    await port.waitFor(() => port.states.has("room"), "the watch to load")

    const savedAt = Date.now()
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 1, "one edit card")

    const [settle] = cards(port)
    expect(settle?.change.path).toBe("a.txt")
    const parsed = DiffBlockSchema.safeParse(settle?.part)
    expect(parsed.success).toBe(true)
    const card = parsed.success ? parsed.data.data : undefined
    expect(card?.hunks.map((hunk) => hunk.text)).toContain("two")
    expect(card?.stat).toBe("+1")
    expect(port.opened).toHaveLength(1)

    const elapsed = Date.now() - savedAt
    console.log(`save → posted edit card: ${elapsed} ms (budget ${MARK_LATENCY_TARGET_MS} ms)`)
    expect(elapsed).toBeLessThan(MARK_LATENCY_TARGET_MS)
    expect(port.reports).toEqual([])
    stop()
  })

  test("catch-up after a gap reads what moved while the app was closed", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    const port = createFakePort(dir)
    port.watchRoom("room", ["*.txt"])
    const first = start(port)

    await port.waitFor(() => port.states.has("room"), "the baseline")
    first()

    writeFileSync(join(dir, "a.txt"), "one\ntwo\n")
    writeFileSync(join(dir, "b.txt"), "brand new\n")

    const second = start(port)
    await port.waitFor(() => cards(port).length >= 2, "the catch-up cards")
    second()

    const caught = cards(port)
    expect(caught.map((settle) => settle.change.path).sort()).toEqual(["a.txt", "b.txt"])

    const changed = caught.find((settle) => settle.change.path === "a.txt")
    expect(changed?.change.diff).toContain("+two")

    const added = caught.find((settle) => settle.change.path === "b.txt")
    expect(added?.change.diff).toContain("@@ -0,0 +1,1 @@")
  })

  test("two rooms watching one file get one card each", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    const port = createFakePort(dir)
    port.watchRoom("left", ["*.txt"])
    port.watchRoom("right", ["a.*"])
    const stop = start(port)

    await port.waitFor(() => port.states.size === 2, "both watches")

    writeFileSync(join(dir, "a.txt"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 2, "one card per room")

    const rooms = cards(port).map((settle) => settle.roomId)
    expect(rooms.sort()).toEqual(["left", "right"])
    expect(new Set(cards(port).map((settle) => settle.change.id)).size).toBe(2)
    expect(port.reports).toEqual([])
    stop()
  })

  test("a file no room watches is never read, and an unchanged save wakes nothing", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    writeFileSync(join(dir, "other.md"), "elsewhere\n")
    const port = createFakePort(dir)
    port.watchRoom("room", ["*.txt"])
    const stop = start(port)

    await port.waitFor(() => port.states.has("room"), "the watch to load")

    writeFileSync(join(dir, "other.md"), "elsewhere, edited\n")
    writeFileSync(join(dir, "a.txt"), "one\n")
    await port.waitFor(() => port.settled.length >= 1, "the settle of the unchanged save")

    const unchanged = port.settled.filter((settle) => settle.kind === "unchanged")
    expect(unchanged.map((settle) => settle.roomId)).toEqual(["room"])
    expect(cards(port)).toEqual([])
    expect(port.digests).toEqual([])
    stop()
  })
})

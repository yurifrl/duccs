import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  type CardSettle,
  type CoreServices,
  DiffBlockSchema,
  MARK_LATENCY_TARGET_MS,
  type StatePort,
} from "@duck/contracts"

import { createWatcherTask } from "./task"
import { createFakePort, type FakePort } from "./testing"

/**
 * The watcher against a real folder: the only way to prove the group, the read,
 * the diff and the card agree on what one save is. Each test writes the watch
 * lists the core would have — absolute paths, as it stores them — starts the
 * task the way the host does, and drives it through the core's port.
 */

const scratch: string[] = []

function tempDir(): string {
  // The real path: the watcher refuses a path through a link, and macOS's temp folder is one.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "duck-watcher-")))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function start(port: FakePort, dataDir = tempDir()): () => void {
  return createWatcherTask().start(
    { watch: port, paths: { dataDir } } as unknown as CoreServices,
    {} as unknown as StatePort,
  )
}

type ChangeSettle = Extract<CardSettle, { kind: "change" }>

function cards(port: FakePort): ChangeSettle[] {
  return port.settled.filter((settle): settle is ChangeSettle => settle.kind === "change")
}

describe("the watcher task", () => {
  test("one save in a watched folder is one edit card, inside the mark budget", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    const port = createFakePort()
    port.watchRoom("room", [join(dir, "*.txt")])
    const stop = start(port)

    await port.waitFor(() => port.states.has("room"), "the watch to load")

    const savedAt = Date.now()
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 1, "one edit card")

    const [settle] = cards(port)
    expect(settle?.change.path).toBe(join(dir, "a.txt"))
    const parsed = DiffBlockSchema.safeParse(settle?.part)
    expect(parsed.success).toBe(true)
    const card = parsed.success ? parsed.data.data : undefined
    expect(card?.file).toBe(join(dir, "a.txt"))
    expect(card?.hunks.map((hunk) => hunk.text)).toContain("two")
    expect(card?.stat).toBe("+1")
    expect(port.opened).toHaveLength(1)

    const elapsed = Date.now() - savedAt
    console.log(`save → posted edit card: ${elapsed} ms (budget ${MARK_LATENCY_TARGET_MS} ms)`)
    expect(elapsed).toBeLessThan(MARK_LATENCY_TARGET_MS)
    expect(port.reports).toEqual([])
    stop()
  })

  test("adding a folder posts no card for what is in it, only for a later save", async () => {
    const dir = tempDir()
    const added = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    writeFileSync(join(added, "old.txt"), "already here\n")
    writeFileSync(join(added, "other.txt"), "already here too\n")
    const port = createFakePort()
    port.watchRoom("room", [join(dir, "*.txt")])
    const stop = start(port)
    await port.waitFor(() => port.states.has("room"), "the watch to load")

    await port.setList({ roomId: "room", paths: [join(dir, "*.txt"), added] })
    await port.waitFor(
      () => port.states.get("room")?.files.some((file) => file.path === join(added, "old.txt")) === true,
      "the added folder's baseline",
    )
    expect(port.opened).toEqual([])
    expect(cards(port)).toEqual([])

    writeFileSync(join(added, "old.txt"), "already here\nand edited\n")
    await port.waitFor(() => cards(port).length === 1, "the card for the save")
    expect(cards(port)[0]?.change.diff).toContain("+and edited")
    expect(cards(port)[0]?.change.diff).not.toContain("+already here")
    stop()
  })

  test("a file that is not text stays quiet in a watched folder, and is reported when named", async () => {
    const dir = tempDir()
    const binary = Buffer.from([0, 1, 2, 3, 0, 255])
    writeFileSync(join(dir, "cache.db"), binary)
    writeFileSync(join(dir, "named.db"), binary)
    writeFileSync(join(dir, "a.txt"), "one\n")
    const port = createFakePort()
    port.watchRoom("room", [dir, join(dir, "named.db")])
    const stop = start(port)
    await port.waitFor(() => port.states.has("room"), "the watch to load")

    writeFileSync(join(dir, "cache.db"), Buffer.from([0, 9, 9, 9]))
    writeFileSync(join(dir, "fresh.db"), Buffer.from([0, 7, 7, 7]))
    writeFileSync(join(dir, "named.db"), Buffer.from([0, 5, 5, 5]))
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 2, "the two cards")
    await Bun.sleep(400)

    expect(cards(port).map((settle) => settle.change.path).sort()).toEqual([
      join(dir, "a.txt"),
      join(dir, "named.db"),
    ])
    expect(port.opened.map((card) => card.path)).not.toContain(join(dir, "cache.db"))
    stop()
  })

  test("catch-up after a gap reads what moved while the app was closed", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    const port = createFakePort()
    port.watchRoom("room", [join(dir, "*.txt")])
    const first = start(port)

    await port.waitFor(() => port.states.has("room"), "the baseline")
    first()

    writeFileSync(join(dir, "a.txt"), "one\ntwo\n")
    writeFileSync(join(dir, "b.txt"), "brand new\n")

    const second = start(port)
    await port.waitFor(() => cards(port).length >= 2, "the catch-up cards")
    second()

    const caught = cards(port)
    expect(caught.map((settle) => settle.change.path).sort()).toEqual([
      join(dir, "a.txt"),
      join(dir, "b.txt"),
    ])

    const changed = caught.find((settle) => settle.change.path === join(dir, "a.txt"))
    expect(changed?.change.diff).toContain("+two")

    const added = caught.find((settle) => settle.change.path === join(dir, "b.txt"))
    expect(added?.change.diff).toContain("@@ -0,0 +1,1 @@")
  })

  test("two rooms watching one file get one card each", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "a.txt"), "one\n")
    const port = createFakePort()
    port.watchRoom("left", [join(dir, "*.txt")])
    port.watchRoom("right", [join(dir, "a.*")])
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
    const port = createFakePort()
    port.watchRoom("room", [join(dir, "*.txt")])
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

  test("a file anywhere on the computer is watched by its full path", async () => {
    const elsewhere = tempDir()
    writeFileSync(join(elsewhere, "far.txt"), "one\n")
    const port = createFakePort()
    port.watchRoom("room", [join(elsewhere, "far.txt")])
    const stop = start(port)

    await port.waitFor(() => port.states.has("room"), "the watch to load")

    writeFileSync(join(elsewhere, "far.txt"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 1, "one edit card")

    expect(cards(port)[0]?.change.path).toBe(join(elsewhere, "far.txt"))
    expect(port.reports).toEqual([])
    stop()
  })

  test("a folder anywhere on the computer covers its whole subtree", async () => {
    const elsewhere = tempDir()
    mkdirSync(join(elsewhere, "notes", "deep"), { recursive: true })
    writeFileSync(join(elsewhere, "notes", "deep", "a.txt"), "one\n")
    const port = createFakePort()
    port.watchRoom("room", [join(elsewhere, "notes")])
    const stop = start(port)

    await port.waitFor(() => port.states.has("room"), "the watch to load")

    writeFileSync(join(elsewhere, "notes", "deep", "a.txt"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 1, "one edit card")

    expect(cards(port)[0]?.change.path).toBe(join(elsewhere, "notes", "deep", "a.txt"))
    expect(port.reports).toEqual([])
    stop()
  })

  test("a watched folder that appears later settles the saves written into it", async () => {
    const project = tempDir()
    const port = createFakePort()
    const late = join(project, "not-yet")
    port.watchRoom("room", [join(late, "*.md")])
    const stop = start(port)

    // The list names a folder that is not there yet; the watcher arms above it and reads
    // nothing. Once the folder appears, the save inside it is the one that must settle.
    await port.waitFor(() => port.states.has("room"), "the watch to load")
    expect(port.reports).toEqual([])

    mkdirSync(late, { recursive: true })
    writeFileSync(join(late, "a.md"), "one\n")
    await port.waitFor(() => cards(port).length === 1, "the card from the folder that appeared")

    expect(cards(port)[0]?.change.path).toBe(join(late, "a.md"))
    expect(port.reports).toEqual([])
    stop()
  })

  test("a folder entry that appears later is watched as the subtree it now is", async () => {
    const project = tempDir()
    const port = createFakePort()
    const late = join(project, "not-yet")
    // The entry names a folder that is not on disk, so it compiles as a single file entry; once
    // the folder exists the list means its whole subtree, and what is already inside is baseline
    // rather than a change. The save after that is the one that must settle (§4).
    port.watchRoom("room", [late])
    const stop = start(port)

    await port.waitFor(() => port.states.has("room"), "the watch to load")
    mkdirSync(join(late, "deep"), { recursive: true })
    writeFileSync(join(late, "deep", "a.md"), "one\n")
    await port.waitFor(
      () => port.states.get("room")?.files.some((file) => file.path.endsWith("a.md")) === true,
      "the folder that appeared to enter the baseline",
    )
    expect(cards(port)).toEqual([])

    writeFileSync(join(late, "deep", "a.md"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 1, "the save inside the folder that appeared")

    expect(cards(port)[0]?.change.path).toBe(join(late, "deep", "a.md"))
    expect(port.reports).toEqual([])
    stop()
  })

  test("a save inside the app's own data folder is internal, watched ancestor or not", async () => {
    const elsewhere = tempDir()
    const dataDir = join(elsewhere, "data")
    mkdirSync(dataDir)
    writeFileSync(join(elsewhere, "a.txt"), "one\n")
    const port = createFakePort()
    port.watchRoom("around", [elsewhere])
    const stop = start(port, dataDir)

    await port.waitFor(() => port.states.has("around"), "the watch to load")

    // The data folder sits inside the watched tree, so its save is the only thing that could
    // settle a card for it; the visible save is the signal to look.
    writeFileSync(join(dataDir, "duck.db"), "sqlite")
    writeFileSync(join(elsewhere, "a.txt"), "one\ntwo\n")
    await port.waitFor(() => cards(port).length === 1, "the visible card")

    expect(cards(port).map((settle) => settle.roomId)).toEqual(["around"])
    expect(cards(port)[0]?.change.path).toBe(join(elsewhere, "a.txt"))
    stop()
  })

  test("a file it cannot stat is reported, and never recorded as a deletion", async () => {
    const dir = tempDir()
    const file = join(dir, "a.txt")
    writeFileSync(file, "one\n")
    const port = createFakePort()
    port.watchRoom("room", [join(dir, "*.txt")])
    const stop = start(port)

    await port.waitFor(() => port.states.has("room"), "the watch to load")

    // A symlink pointing at itself fails every stat for a reason that is not the file being
    // gone, so the change is skipped: nothing wakes, and the room still remembers the file.
    rmSync(file)
    symlinkSync("a.txt", file)
    await port.waitFor(() => port.reports.length === 1, "the read failure")

    expect(port.reports.map((report) => report.context)).toEqual([`read ${file}`])
    expect(cards(port)).toHaveLength(0)
    expect(port.settled.map((settle) => settle.kind)).toEqual(["unchanged"])
    expect(port.states.get("room")?.files.map((recorded) => recorded.path)).toEqual([file])
    stop()
  })
})

test("an enabled folder catches future files, skips excluded children and stops cleanly", async () => {
  const root = tempDir()
  const folder = join(root, "src[1]")
  const child = join(folder, "lib")
  const skip = join(child, "generated.cpp")
  const live = join(child, "later.cpp")
  mkdirSync(child, { recursive: true })
  writeFileSync(skip, "skip")
  writeFileSync(join(root, "sibling.cpp"), "outside")
  const port = createFakePort()
  let enabled = true
  port.lists = async () => [{
    roomId: "room", watch: { roomId: "room", paths: [] },
    workspaces: [{
      id: "source", name: "source", root, kind: "dir", roomId: "room", grants: [],
      watches: enabled ? [
        { path: folder, kind: "dir", enabled: true },
        { path: skip, kind: "file", enabled: false },
      ] : [],
    }],
  }]
  const stop = start(port)
  try {
    await port.waitFor(() => port.states.has("room"), "initial directory scan")
    expect(port.states.get("room")?.files).toEqual([])
    writeFileSync(skip, "still ignored")
    writeFileSync(live, "new")
    await port.waitFor(() => cards(port).length >= 1, "a new nested file")
    expect(cards(port).map((card) => card.change.path)).toEqual([live])
    expect(cards(port)[0]?.workspaceRoot).toBe(root)
    enabled = false
    port.watchRoom("room", [])
    await port.waitFor(() => port.states.get("room")?.files.length === 0, "unwatched folder")
    expect(port.states.get("room")?.files).toEqual([])
  } finally {
    stop()
  }
})

test("a workspace only records explicitly marked files, including literal pattern characters", async () => {
  const dir = tempDir()
  const marked = join(dir, "row[1].cpp")
  const neighbor = join(dir, "row1.cpp")
  writeFileSync(marked, "a")
  writeFileSync(neighbor, "b")
  const port = createFakePort()
  const files: string[] = []
  port.lists = async () => [{
    roomId: "room", watch: { roomId: "room", paths: [] },
    workspaces: [{
      id: "source", name: "source", root: dir, kind: "dir", roomId: "room", grants: [],
      watches: files.map((path) => ({ path, kind: "file", enabled: true })),
    }],
  }]
  const stop = start(port)
  try {
    await port.waitFor(() => port.states.has("room"), "empty workspace")
    expect(port.states.get("room")?.files).toEqual([])
    files.push(marked)
    port.watchRoom("room", [])
    await port.waitFor(() => port.states.get("room")?.files.length === 1, "one baseline")
    expect(port.states.get("room")?.files[0]?.path).toBe(marked)
    writeFileSync(neighbor, "ignored")
    writeFileSync(marked, "tracked")
    await port.waitFor(() => cards(port).length === 1, "one change")
    expect(cards(port).map((card) => card.change.path)).toEqual([marked])
    files.length = 0
    port.watchRoom("room", [])
    await port.waitFor(() => port.states.get("room")?.files.length === 0, "no more subscriptions")
  } finally {
    stop()
  }
})

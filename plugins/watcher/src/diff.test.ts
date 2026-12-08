import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { MAX_DIFF_FILE_BYTES } from "@duck/contracts"

import { diffText, looksBinary, wholeFile } from "./diff"
import { hunksFromPatch, statOfHunks } from "./edit-card"
import { snapshot } from "./file"

const scratch: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "duck-watcher-"))
  scratch.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("a diff", () => {
  test("an added line is one add hunk beside its context", () => {
    const hunks = hunksFromPatch(diffText("one\ntwo\n", "one\ntwo\nthree\n", "a.txt").patch)

    expect(hunks[0]).toEqual({ kind: "hunk", text: "@@ -1,2 +1,3 @@" })
    expect(hunks.filter((hunk) => hunk.kind === "add").map((hunk) => hunk.text)).toEqual(["three"])
    expect(hunks.filter((hunk) => hunk.kind === "ctx").map((hunk) => hunk.text)).toEqual([
      "one",
      "two",
    ])
    expect(statOfHunks(hunks)).toBe("+1")
  })

  test("a removed line is one del hunk", () => {
    const hunks = hunksFromPatch(diffText("one\ntwo\n", "one\n", "a.txt").patch)

    expect(hunks.filter((hunk) => hunk.kind === "del").map((hunk) => hunk.text)).toEqual(["two"])
    expect(statOfHunks(hunks)).toBe("−1")
  })

  test("an untouched run around a change comes back as context, three lines either side", () => {
    const before = `${Array.from({ length: 20 }, (_, index) => `line ${index}`).join("\n")}\n`
    const after = before.replace("line 10", "line ten")
    const hunks = hunksFromPatch(diffText(before, after, "a.txt").patch)

    expect(hunks.filter((hunk) => hunk.kind === "ctx").map((hunk) => hunk.text)).toEqual([
      "line 7",
      "line 8",
      "line 9",
      "line 11",
      "line 12",
      "line 13",
    ])
    expect(statOfHunks(hunks)).toBe("+1 −1")
  })

  test("a file with no baseline is all adds, under a header that says so", () => {
    const { patch } = wholeFile("one\ntwo\n", "a.txt")
    const hunks = hunksFromPatch(patch)

    expect(hunks[0]).toEqual({ kind: "hunk", text: "@@ -0,0 +1,2 @@" })
    expect(statOfHunks(hunks)).toBe("+2")
  })

  test("bytes with a NUL are not text", () => {
    expect(looksBinary(new Uint8Array([0x61, 0x00, 0x62]))).toBe(true)
    expect(looksBinary(new TextEncoder().encode("plain text"))).toBe(false)
  })
})

describe("reading a watched file", () => {
  test("a file at the cap is read whole; one byte over is too large to diff", async () => {
    const dir = tempDir()
    const atCap = "a".repeat(MAX_DIFF_FILE_BYTES)
    const overCap = "b".repeat(MAX_DIFF_FILE_BYTES + 1)
    writeFileSync(join(dir, "at-cap.txt"), atCap)
    writeFileSync(join(dir, "over-cap.txt"), overCap)

    const small = await snapshot(join(dir, "at-cap.txt"))
    expect(small.exists).toBe(true)
    expect(small.tooLarge).toBeUndefined()
    expect(small.content).toBe(atCap)
    expect(small.hash).toHaveLength(64)

    const large = await snapshot(join(dir, "over-cap.txt"))
    expect(large.exists).toBe(true)
    expect(large.tooLarge).toBe(true)
    expect(large.content).toBeUndefined()
    expect(large.hash).toHaveLength(64)
  })

  test("a path that is gone reads as gone, and a binary file keeps no text", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, "blob.bin"), new Uint8Array([0x61, 0x00, 0x62]))

    expect(await snapshot(join(dir, "missing.txt"))).toEqual({ exists: false, hash: "", size: 0 })

    const blob = await snapshot(join(dir, "blob.bin"))
    expect(blob.exists).toBe(true)
    expect(blob.binary).toBe(true)
    expect(blob.content).toBeUndefined()
  })
})

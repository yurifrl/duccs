import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { MAX_DIFF_FILE_BYTES } from "@duck/contracts"

import { hashOfText, snapshot } from "./file"

const made: string[] = []

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "duck-file-"))
  made.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of made.splice(0)) {
    chmodSync(dir, 0o700)
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("one file as the watcher reads it", () => {
  test("a text file comes back hashed, with its words kept for the next diff", async () => {
    const dir = folder()
    const file = join(dir, "a.txt")
    writeFileSync(file, "one\ntwo\n")

    expect(await snapshot(file)).toMatchObject({
      exists: true,
      hash: hashOfText("one\ntwo\n"),
      size: 8,
      content: "one\ntwo\n",
    })
  })

  test("a path that is gone reports no file, and no hash", async () => {
    expect(await snapshot(join(folder(), "gone.txt"))).toEqual({ exists: false, hash: "", size: 0 })
  })

  test("a file above the cap is hashed as it streams, and never read whole", async () => {
    const dir = folder()
    const file = join(dir, "big.txt")
    const text = "a".repeat(MAX_DIFF_FILE_BYTES + 1)
    writeFileSync(file, text)

    const read = await snapshot(file)
    expect(read).toMatchObject({ exists: true, size: MAX_DIFF_FILE_BYTES + 1, tooLarge: true })
    expect(read.hash).toBe(hashOfText(text))
    // The `before` side of a diff is only kept for a file it may hold whole.
    expect(read.content).toBeUndefined()
  })

  test("a binary file is hashed, and carries no words at all", async () => {
    const dir = folder()
    const file = join(dir, "a.bin")
    writeFileSync(file, "a\u0000b")

    const read = await snapshot(file)
    expect(read).toMatchObject({ exists: true, hash: hashOfText("a\u0000b"), binary: true })
    expect(read.content).toBeUndefined()
  })

  test("a file its parent denies is a failure, never a deletion", async () => {
    const locked = join(folder(), "locked")
    mkdirSync(locked)
    writeFileSync(join(locked, "a.txt"), "one\n")
    chmodSync(locked, 0o000)
    try {
      // Only a file that is not there is gone. A stat denied by the folder above it leaves
      // the file's state unknown, and the caller reports the failure instead of recording a
      // deletion nothing on disk supports (§4).
      await expect(snapshot(join(locked, "a.txt"))).rejects.toMatchObject({ code: "EACCES" })
    } finally {
      chmodSync(locked, 0o700)
    }
  })
})

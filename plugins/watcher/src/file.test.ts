import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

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

  /**
   * F16: every `stat` failure — a permission the process does not have, a
   * descriptor limit, a vanished parent — is answered with the same "no file"
   * a deletion gets, so the caller cannot tell a lost file from an unreadable
   * one. This pins that indistinguishability at the seam the diff is built on.
   */
  test("a file the process may not stat is reported exactly as a deleted one (F16)", async () => {
    const dir = folder()
    const file = join(dir, "a.txt")
    writeFileSync(file, "one\ntwo\n")
    chmodSync(dir, 0o000)

    expect(await snapshot(file)).toEqual(await snapshot(join(dir, "never-there.txt")))
    expect(await snapshot(file)).toEqual({ exists: false, hash: "", size: 0 })
  })

  /** The other half of the asymmetry: once `stat` passes, a read error is thrown, not swallowed. */
  test("a file that stats but may not be read rejects instead (F16)", async () => {
    const dir = folder()
    const file = join(dir, "a.txt")
    writeFileSync(file, "one\ntwo\n")
    chmodSync(file, 0o000)

    await expect(snapshot(file)).rejects.toThrow(/EACCES|permission denied/i)
  })
})

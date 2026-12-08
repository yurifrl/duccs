import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { type TempProject, tempProject } from "../testing"
import { acquireLock, readLockOwner, StorageLockError } from "./lock"

const folders: TempProject[] = []

afterEach(() => {
  const folder = folders.pop()
  folder?.done()
})

function folder(): TempProject {
  const made = tempProject()
  folders.push(made)
  return made
}

describe("acquireLock", () => {
  test("a second core on the same folder is refused", () => {
    const root = folder().root
    const file = join(root, "duck.lock")
    const held = acquireLock(file, root)

    expect(() => acquireLock(file, root)).toThrow(StorageLockError)
    expect(readLockOwner(file)?.pid).toBe(held.owner.pid)

    held.release()
    expect(existsSync(file)).toBe(false)
  })

  test("a lock left by a process that is gone is taken", () => {
    const root = folder().root
    const file = join(root, "duck.lock")
    // Pid 2^22 - 1 is above the platform's pid ceiling; nothing can be running there.
    writeFileSync(file, JSON.stringify({ pid: 4_194_303, startedAt: 0, dataDir: root }))

    const lock = acquireLock(file, root)

    expect(lock.owner.pid).toBe(process.pid)
    expect(readLockOwner(file)?.pid).toBe(process.pid)
    lock.release()
  })

  test("an unreadable lock file is stale", () => {
    const root = folder().root
    const file = join(root, "duck.lock")
    writeFileSync(file, "not json")

    const lock = acquireLock(file, root)

    expect(lock.owner.pid).toBe(process.pid)
    lock.release()
  })
})

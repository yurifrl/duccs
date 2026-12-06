import { readFileSync, unlinkSync, writeFileSync } from "node:fs"

/**
 * One core per project folder (§12). The lock file names the process that took
 * it; a second start reads it and is refused before the database is opened. A
 * file left by a process that is gone is stale, and the next start takes it.
 */

export interface LockOwner {
  pid: number
  startedAt: number
  root: string
}

export class StorageLockError extends Error {
  readonly file: string
  /** The core holding the folder, when the file could be read. */
  readonly owner: LockOwner | null

  constructor(file: string, owner: LockOwner | null) {
    super(
      owner
        ? `${file} is held by core pid ${owner.pid} (started ${new Date(owner.startedAt).toISOString()})`
        : `${file} is held by another core`,
    )
    this.name = "StorageLockError"
    this.file = file
    this.owner = owner
  }
}

export interface StorageLock {
  readonly file: string
  readonly owner: LockOwner
  /** Removes the file, unless another core has replaced it. */
  release(): void
}

/** The owner a lock file names, or null when it is gone or unreadable. */
export function readLockOwner(file: string): LockOwner | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const { pid, startedAt, root } = parsed as Partial<LockOwner>
  if (typeof pid !== "number" || typeof startedAt !== "number" || typeof root !== "string") return null
  return { pid, startedAt, root }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // A process this user may not signal is still running.
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

export function acquireLock(file: string, root: string): StorageLock {
  const owner: LockOwner = { pid: process.pid, startedAt: Date.now(), root }
  const content = JSON.stringify(owner)
  try {
    writeFileSync(file, content, { flag: "wx" })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    const held = readLockOwner(file)
    // The owner is alive, so the folder is taken — including when it is this
    // process, because a second core in one process is still a second writer.
    if (held && isAlive(held.pid)) throw new StorageLockError(file, held)
    // The process that wrote it is gone: the file is stale, and the folder is free.
    unlinkSync(file)
    try {
      writeFileSync(file, content, { flag: "wx" })
    } catch (retry) {
      if ((retry as NodeJS.ErrnoException).code !== "EEXIST") throw retry
      throw new StorageLockError(file, readLockOwner(file))
    }
  }
  return {
    file,
    owner,
    release: () => {
      if (readLockOwner(file)?.pid === owner.pid) unlinkSync(file)
    },
  }
}

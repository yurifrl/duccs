import { Database } from "bun:sqlite"
import { readFileSync, unlinkSync, writeFileSync } from "node:fs"

/**
 * One core per data folder (§12). The lock file names the process that took it;
 * a second start reads it and is refused before the database is opened. A file
 * left by a process that is gone is stale, and the next start takes it.
 */

export interface LockOwner {
  pid: number
  startedAt: number
  dataDir: string
  /** A command holds the folder briefly. A session publishes a private pipe. */
  channel?: string
}

export class StorageLockError extends Error {
  readonly file: string
  /** The core holding the data folder, when the file could be read. */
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

/** The owner a lock file names, or null when it is gone or malformed. */
export function readLockOwner(file: string): LockOwner | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT")
      return null
    throw error
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const { pid, startedAt, dataDir, channel } = parsed as Partial<LockOwner>
  if (typeof pid !== "number" || typeof startedAt !== "number" || typeof dataDir !== "string")
    return null
  return { pid, startedAt, dataDir, ...(typeof channel === "string" ? { channel } : {}) }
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

/** A live owner is authoritative even while its transport is still starting. */
export function liveLockOwner(file: string): LockOwner | null {
  const owner = readLockOwner(file)
  return owner && isAlive(owner.pid) ? owner : null
}

export function acquireLock(file: string, dataDir: string, channel?: string): StorageLock {
  const owner: LockOwner = { pid: process.pid, startedAt: Date.now(), dataDir, channel }
  // Serialize the check and replacement of a stale PID across concurrent starts.
  // SQLite drops the advisory lock on process death. Never open the user database here.
  const gate = new Database(file + ".guard")
  try {
    gate.exec("PRAGMA busy_timeout = 3000; BEGIN IMMEDIATE")
    const held = liveLockOwner(file)
    if (held) throw new StorageLockError(file, held)
    try {
      unlinkSync(file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    writeFileSync(file, JSON.stringify(owner), { flag: "wx", mode: 0o600 })
  } finally {
    gate.close()
  }

  let released = false
  return {
    file,
    owner,
    release() {
      if (released) return
      released = true
      const held = readLockOwner(file)
      if (held?.pid === owner.pid && held.startedAt === owner.startedAt) unlinkSync(file)
    },
  }
}

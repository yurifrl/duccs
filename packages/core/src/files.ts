import { randomUUID } from "node:crypto"
import { constants } from "node:fs"
import {
  type FileHandle, copyFile, link, lstat, mkdir, open, opendir, realpath, stat, unlink,
} from "node:fs/promises"
import { basename, dirname, join, relative, resolve } from "node:path"

import { type FileReadReply, type FileWriteReply, MAX_EDIT_FILE_BYTES } from "@duck/contracts"
import { type FileAccess, realOfDeepest, watchedPath } from "@duck/contracts/watch-paths"

import { CommandRefusedError } from "./client/commands"
import { createWriteOrder } from "./storage/write-order"

async function checkedPath(path: string, rules: FileAccess, dataDir: string) {
  const opened = await watchedPath(rules, dataDir, path)
  if ("refusal" in opened) throw new CommandRefusedError(opened.refusal)
  return opened.absolute
}

function invalidText() {
  return new CommandRefusedError("Only UTF-8 text files can be edited")
}

/** Positional reads leave the handle ready to write from byte zero. */
async function readText(handle: FileHandle, limit = MAX_EDIT_FILE_BYTES) {
  const bytes = Buffer.alloc(limit + 1)
  let size = 0
  while (size < bytes.length) {
    const read = await handle.read(bytes, size, bytes.length - size, size)
    if (!read.bytesRead) break
    size += read.bytesRead
  }
  const truncated = size > limit
  const data = bytes.subarray(0, Math.min(size, limit))
  const text = data.toString("utf8")
  if (!truncated && !Buffer.from(text).equals(data)) throw invalidText()
  if (text.includes("\0")) throw invalidText()
  return { text, truncated }
}

/** One file's text, cut at the size a save may carry (§10). */
export async function readWatchedFile(
  path: string,
  rules: FileAccess,
  dataDir: string,
): Promise<FileReadReply> {
  const absolute = await checkedPath(path, rules, dataDir)
  const handle = await open(absolute, "r")
  try {
    const file = await handle.stat({ bigint: true })
    if (!file.isFile()) throw new CommandRefusedError("Select a regular text file")
    return { path: absolute, fileId: identity(file), ...(await readText(handle)) }
  } finally {
    await handle.close()
  }
}

function conflict() {
  return new CommandRefusedError("Changed on disk. Compare your draft before saving.")
}

export function identity(file: { dev: bigint; ino: bigint }) {
  return `file:${file.dev}:${file.ino}`
}

async function fileIdentity(path: string, inspect = stat) {
  try {
    const file = await inspect(path, { bigint: true })
    if (!file.isFile()) throw new CommandRefusedError("Select a regular text file")
    return identity(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    return undefined
  }
}

/** Probe an existing name on the target volume. The spelling of a mount
 * point itself is governed by its parent volume, so use a child there. */
async function foldsCase(folder: string): Promise<boolean> {
  async function sameName(path: string) {
    const alternate = path.replace(/[a-z](?=[^a-z]*$)/i, (letter) =>
      letter === letter.toLowerCase() ? letter.toUpperCase() : letter.toLowerCase(),
    )
    try {
      // On a case-sensitive disk, A can be a separate symlink to a.
      if ((await lstat(alternate)).isSymbolicLink()) return false
      return (await realpath(alternate)) === path
    } catch {
      return false
    }
  }

  const parent = dirname(folder)
  if (parent !== folder && /[a-z]/i.test(basename(folder))) {
    const [here, above] = await Promise.all([stat(folder), stat(parent)])
    if (here.dev === above.dev) return sameName(folder)
  }
  const entries = await opendir(folder).catch(() => undefined)
  if (entries) {
    for await (const entry of entries) {
      if (!entry.isSymbolicLink() && /[a-z]/i.test(entry.name)) return sameName(join(folder, entry.name))
    }
  }
  // No name to probe. The filesystem still arbitrates exclusive creation.
  return false
}

async function pathKey(path: string, existing: boolean) {
  // A loose watch can allow a symlink. Its destination shares the path
  // reservation even when the target volume cannot publish a hard link.
  if (existing) {
    try {
      if ((await lstat(path)).isSymbolicLink()) path = await realpath(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw conflict()
      throw error
    }
  }
  // Hard links can have several real names. Resolve the directory here and
  // use device and inode to join different entries for an existing file.
  const at = await realOfDeepest(dirname(path))
  if (!at) throw conflict()
  const canonical = resolve(at.real, relative(at.path, path))
  return (await foldsCase(at.real)) ? canonical.toLowerCase().normalize() : canonical
}

async function compare(handle: FileHandle, expected: string) {
  const current = await readText(handle, Math.min(Buffer.byteLength(expected), MAX_EDIT_FILE_BYTES))
  if (current.truncated || current.text !== expected) throw conflict()
}

/** Volumes such as exFAT can change a file's ID as it gains or loses its
 * first bytes. Compare the path with the still-open handle at completion. */
async function verify(handle: FileHandle, path: string, text: string, inspect = stat) {
  await compare(handle, text)
  const [held, named] = await Promise.all([handle.stat({ bigint: true }), fileIdentity(path, inspect)])
  if (identity(held) !== named) throw conflict()
}

async function publish(
  handle: FileHandle,
  staged: string,
  absolute: string,
  text: string,
  grant?: AbortSignal,
) {
  await verify(handle, staged, text, lstat)
  grant?.throwIfAborted()
  try {
    // Publish the complete inode only if the destination is still free.
    await link(staged, absolute)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== "ENOTSUP" && code !== "EOPNOTSUPP") throw error

    // Volumes without hard links still support exclusive creation. A copy
    // has its own identity, so check the bytes on the new file itself.
    await verify(handle, staged, text, lstat)
    grant?.throwIfAborted()
    await copyFile(staged, absolute, constants.COPYFILE_EXCL)
    const published = await open(absolute, "r")
    try {
      await verify(published, absolute, text)
    } finally {
      await published.close()
    }
    return
  }
  await verify(handle, absolute, text)
}

/** Keep the handle open until its temporary name is gone. Another program
 * can replace that name, in which case the replacement is not ours to remove. */
async function release(handle: FileHandle, staged?: string) {
  try {
    if (staged) {
      const inode = identity(await handle.stat({ bigint: true }))
      if ((await fileIdentity(staged, lstat)) === inode) await unlink(staged)
    }
  } finally {
    await handle.close()
  }
}

/** Both disk saves and database drafts must round-trip through the same text editor. */
export function checkedEditorBytes(text: string, path: string): number {
  if (text.includes("\0") || !text.isWellFormed()) throw invalidText()
  const bytes = Buffer.byteLength(text, "utf8")
  if (bytes > MAX_EDIT_FILE_BYTES) {
    throw new CommandRefusedError(
      `"${path}" is ${bytes} bytes; a save carries at most ${MAX_EDIT_FILE_BYTES}`,
    )
  }
  return bytes
}

/** One writer per core. All rooms share it, even if they reach a file by different names. */
export function openFileWriter(dataDir: string, inTurn = createWriteOrder(), openFile = open) {
  return async function writeWatchedFile(
    path: string,
    text: string,
    rules: FileAccess,
    expected?: string | null,
    recheck?: () => Promise<AbortSignal>,
  ): Promise<FileWriteReply> {
    const bytes = checkedEditorBytes(text, path)

    // Drop stale reservations before retrying. A continuously replaced file is a conflict.
    for (let attempt = 0; attempt < 3; attempt++) {
      const absolute = await checkedPath(path, rules, dataDir)
      const file = await fileIdentity(absolute)
      if (!file && typeof expected === "string") throw conflict()
      if (file && expected === null) throw conflict()

      let staged: string | undefined
      let handle: FileHandle | undefined
      try {
        // A new file must not expose an empty base to another name. Its private
        // inode joins the same reservation as the destination before publication.
        let inode = file
        if (!inode) {
          const grant = await recheck?.()
          const folder = dirname(absolute)
          grant?.throwIfAborted()
          await mkdir(folder, { recursive: true })
          const candidate = join(folder, `.duccs-save-${randomUUID()}`)
          grant?.throwIfAborted()
          handle = await openFile(candidate, "wx+")
          staged = candidate
          inode = identity(await handle.stat({ bigint: true }))
        }

        const key = await pathKey(absolute, file !== undefined)
        const saved = await inTurn([key, inode], async () => {
          const grant = await recheck?.()
          await checkedPath(absolute, rules, dataDir)
          const [current, target] = await Promise.all([pathKey(absolute, file !== undefined), fileIdentity(absolute)])
          if (current !== key || target !== file) return

          if (!handle) {
            try {
              handle = await openFile(absolute, "r+")
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code === "ENOENT") return
              throw error
            }
            if (identity(await handle.stat({ bigint: true })) !== inode) return
            if (typeof expected === "string") await compare(handle, expected)
          }

          // Revocation can arrive during the read. Once a write begins, finish
          // its matching truncate so a shorter edit leaves no stale tail.
          grant?.throwIfAborted()
          await handle.writeFile(text)
          if (staged) {
            try {
              await publish(handle, staged, absolute, text, grant)
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code === "EEXIST") {
                if (expected === null) throw conflict()
                return
              }
              throw error
            }
            // On macOS a second writer can resolve the published name via
            // its temporary hard link. Drop that name before yielding the turn.
            const published = handle
            handle = undefined
            await release(published, staged)
          } else {
            await handle.truncate(bytes)
            await verify(handle, absolute, text)
          }
          return { path: absolute, bytes }
        })
        if (saved) return saved
      } finally {
        if (handle) await release(handle, staged)
      }
    }
    throw conflict()
  }
}

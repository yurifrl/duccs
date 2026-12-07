import { readFile, stat } from "node:fs/promises"

/** The errno-shaped part of a filesystem failure, without trusting the error's type. */
interface ErrnoLike {
  code?: unknown
  message?: unknown
}

/**
 * One line for a filesystem failure, named by the mount path the duck used rather than the host
 * folder behind it: a tool answers a user mistake in words and never throws (§5). ENOENT is the
 * one case each tool usually answers itself, so it is not listed here.
 */
export function fsErrorLine(error: unknown, path: string): string {
  const failure = error as ErrnoLike
  switch (failure.code) {
    case "ENOENT":
      return `There is no ${path}.`
    case "EISDIR":
      return `${path} is a folder, not a file.`
    case "ENOTDIR":
      return `Part of ${path} is a file, not a folder.`
    case "EACCES":
    case "EPERM":
      return `${path} is not allowed: the host refused the call.`
    default:
      return `${path} failed: ${String(failure.message ?? error)}`
  }
}

/**
 * A file's text, or the line that says why it cannot be read as text. `search` uses it to skip
 * what is not text instead of reporting a file it could not read.
 */
export async function readTextFile(
  absolute: string,
  path: string,
  maxBytes: number,
): Promise<{ text: string } | { error: string }> {
  let size: number
  try {
    const details = await stat(absolute)
    if (!details.isFile()) return { error: `${path} is a folder, not a file.` }
    size = details.size
  } catch (error) {
    return { error: fsErrorLine(error, path) }
  }
  if (size > maxBytes) {
    return {
      error: `${path} is ${size} bytes, above the ${maxBytes} this tool reads. Search it instead.`,
    }
  }

  let bytes: Buffer
  try {
    bytes = await readFile(absolute)
  } catch (error) {
    return { error: fsErrorLine(error, path) }
  }
  // A NUL byte in a text file is the cheapest sign there is none of it in a binary.
  if (bytes.includes(0)) return { error: `${path} is binary, so it has no text to read.` }
  return { text: bytes.toString("utf8") }
}

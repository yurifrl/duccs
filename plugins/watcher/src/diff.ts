import { formatPatch, structuredPatch } from "diff"

/**
 * One file's diff as a change record stores it (§4, §6): the unified patch, and
 * the reason the card has no hunks when it has none on purpose — a file above
 * `MAX_DIFF_FILE_BYTES`, or bytes that are not text. The record keeps the patch
 * and the card is drawn from it, so a replayed record draws the same card it
 * drew when the save happened (§8).
 */

export interface FileDiff {
  /** The unified diff, stored on the change record. */
  patch: string
  /** Why the card carries no hunks, when it carries none on purpose. */
  note?: string
}

/** The patch for two versions of one text, with no I/O. */
export function diffText(before: string, after: string, path: string): FileDiff {
  const patch = structuredPatch(path, path, before, after, "", "", { context: 3 })
  return { patch: formatPatch(patch) }
}

/** A whole file as adds: a file with no baseline has nothing to compare against. */
export function wholeFile(text: string, path: string): FileDiff {
  const lines = text.split("\n")
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
  const body = lines.map((line) => `+${line}`).join("\n")
  return {
    patch: `--- ${path}\n+++ ${path}\n@@ -0,0 +1,${lines.length} @@\n${body}\n`,
  }
}

/** A change this build cannot draw: an empty patch and the line the card shows instead. */
export function undiffable(note: string): FileDiff {
  return { patch: "", note }
}

/** Whether the bytes look like text: a NUL in the first block means they do not. */
export function looksBinary(bytes: Uint8Array): boolean {
  for (const byte of bytes.subarray(0, 8000)) if (byte === 0) return true
  return false
}

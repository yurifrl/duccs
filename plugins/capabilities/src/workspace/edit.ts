import { MAX_TOOL_READ_BYTES, type Tool } from "@duck/contracts"
import { z } from "zod"
import { writeFile } from "node:fs/promises"

import { resolveMountPath } from "../mounts"
import { fsErrorLine, readTextFile } from "./paths"

export const editParameters = z.object({
  /** One file, absolute inside a writable mount (§7). */
  path: z.string().min(1).describe("File to edit, such as /work/notes.md."),
  /** The exact text to replace. Long enough to name one place, or `replaceAll` decides which. */
  old: z.string().min(1).describe("The exact text to replace."),
  /** What takes its place; empty deletes the matched text. */
  new: z.string().describe("The text that replaces it; empty deletes it."),
  /**
   * Whether every occurrence changes. Off by default so an edit that matches twice is refused
   * rather than quietly changing a place the duck never saw (§5).
   */
  replaceAll: z.boolean().default(false).describe("Replace every occurrence instead of exactly one."),
})

/**
 * `edit` (§7): one piece of a file replaced by another. It matches on the text the duck read, not
 * on a line number, so a file that changed underneath the call still edits the right thing or
 * refuses; the replacement goes in literally, so a `$` in it is a `$`.
 */
export const edit: Tool = {
  name: "edit",
  description:
    "Replace one exact piece of a file's text. Send the old text long enough to appear once; if it " +
    "appears more than once the call is refused, and replaceAll: true changes every occurrence. " +
    "Only folders with write access may be edited.",
  parameters: editParameters,
  afterCrash: "interrupt",
  async execute(args, ctx) {
    const { path, old: before, new: after, replaceAll } = editParameters.parse(args)
    const found = await resolveMountPath(ctx.mounts, path, { write: true, ctx })
    if ("error" in found) return { output: found.error }

    const file = await readTextFile(found.absolute, path, MAX_TOOL_READ_BYTES)
    if ("error" in file) return { output: file.error }

    const at = file.text.indexOf(before)
    if (at === -1) {
      return { output: `${path} does not contain that text, so nothing changed.` }
    }

    let next: string
    let count = 1
    if (replaceAll) {
      count = file.text.split(before).length - 1
      next = file.text.split(before).join(after)
    } else {
      const second = file.text.indexOf(before, at + before.length)
      if (second !== -1) {
        return {
          output:
            `That text appears more than once in ${path}, so the call was refused. Send a longer ` +
            "piece that names one place, or replaceAll: true to change every one.",
        }
      }
      next = file.text.slice(0, at) + after + file.text.slice(at + before.length)
    }

    try {
      await writeFile(found.absolute, next, "utf8")
    } catch (error) {
      return { output: fsErrorLine(error, path) }
    }
    return { output: `edited ${path} (${count} replacement${count === 1 ? "" : "s"})` }
  },
}

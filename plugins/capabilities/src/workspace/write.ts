import type { Tool } from "@duck/contracts"
import { z } from "zod"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

import { resolveMountPath } from "../mounts"
import { fsErrorLine } from "./paths"

export const writeParameters = z.object({
  /** Where the file goes, absolute inside a writable mount, such as `/work/notes.md` (§7). */
  path: z.string().min(1).describe("File to write, such as /work/notes.md."),
  /**
   * The whole file. A call replaces what was there, so send all of it rather than only the new
   * part; `edit` is for changing a piece of a file that is already right.
   */
  content: z.string().describe("The file's whole text. Each call replaces the file."),
})

/**
 * `write` (§7): a whole file, created or replaced. The folders above it are made on the way, so a
 * duck that decides on `/work/notes/day-1.md` does not have to spend a call on the folder first.
 * Only a writable mount takes it; the mount check is the permission, not a separate rule here.
 */
export const write: Tool = {
  name: "write",
  description:
    "Write a whole file, creating it and the folders above it if they are new. Each call replaces " +
    "the file, so send the complete text. Only writable folders accept changes. /watch and /skills " +
    "are read-only. To change part of an existing file, edit it instead.",
  parameters: writeParameters,
  afterCrash: "interrupt",
  async execute(args, ctx) {
    const { path, content } = writeParameters.parse(args)
    const found = await resolveMountPath(ctx.mounts, path, { write: true, ctx })
    if ("error" in found) return { output: found.error }

    try {
      await mkdir(dirname(found.absolute), { recursive: true })
      await writeFile(found.absolute, content, "utf8")
    } catch (error) {
      return { output: fsErrorLine(error, path) }
    }
    return { output: `wrote ${Buffer.byteLength(content, "utf8")} bytes to ${path}` }
  },
}

import { MAX_TOOL_READ_BYTES, type Tool } from "@duck/contracts"
import { z } from "zod"

import { resolveMountPath } from "../mounts"
import { readTextFile } from "./paths"

export const readParameters = z.object({
  /** One file, absolute inside a mount the duck has, such as `/work/notes.md` (§7). */
  path: z.string().min(1).describe("File to read, such as /work/notes.md."),
})

/**
 * `read` (§7): one file's text, whole unless it is long enough that the tail would cost more than
 * it is worth. The text is returned as it is — no line numbers — because `edit` matches the text
 * the duck just read, not a version of it with pointers added.
 */
export const read: Tool = {
  name: "read",
  description:
    "Read one file. Send the path inside one of your folders, such as /work/notes.md. A file past " +
    "1 MB is refused: search a big folder, or read a piece of it, instead.",
  parameters: readParameters,
  afterCrash: "rerun",
  async execute(args, ctx) {
    const { path } = readParameters.parse(args)
    const found = await resolveMountPath(ctx.mounts, path, { ctx })
    if ("error" in found) return { output: found.error }

    const file = await readTextFile(found.absolute, path, MAX_TOOL_READ_BYTES)
    if ("error" in file) return { output: file.error }
    return { output: file.text === "" ? `${path} is empty.` : file.text }
  },
}

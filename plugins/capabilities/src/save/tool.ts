import type { Tool } from "@duck/contracts"
import { z } from "zod"

export const saveParameters = z.object({
  /** The id of a save target, as the duck sheet lists it. */
  target: z.string().min(1),
  kind: z.enum(["message", "surface"]),
  /** A message id, or a surface id. */
  id: z.string().min(1),
  /** The surface version to write; only for `surface`, and the current one when left out (§6). */
  version: z.number().int().nonnegative().optional(),
})

/**
 * The `save` tool (§10). The core resolves the message or the surface version and hands the entry
 * to the target, so the tool never assembles one: it names what to write and reports where it went.
 */
export const saveTool: Tool = {
  name: "save",
  description:
    "Save one message, or one surface version, into the person's own folder through a save target. " +
    "Name a target the duck sheet lists; it picks the folder, the file name and the format. " +
    "Answers with the path it wrote.",
  parameters: saveParameters,
  // A save writes outside the room, and the room has no record of whether it landed, so a crash
  // stops the turn rather than writing the same file twice on a re-run (§10).
  afterCrash: "interrupt",
  async execute(args, ctx) {
    const { target, kind, id, version } = saveParameters.parse(args)
    // A message is one entry, not a series: a version here is a mistake the model can drop.
    if (kind === "message" && version !== undefined) {
      return { output: `Messages have no versions; drop \`version\` to save ${id}.` }
    }
    try {
      const written = await ctx.services.save.run({ target, kind, id, version })
      return { output: `Saved ${id} through ${target} to ${written.path}.` }
    } catch (error) {
      // An unknown target, or a folder that refuses a write, is the person's to fix: the reason
      // goes back as one line rather than as a throw (§5, §10).
      const reason = error instanceof Error ? error.message : String(error)
      return { output: `Could not save ${id} through ${target}: ${reason}` }
    }
  },
}

import type { Tool, ToolResult } from "@duck/contracts"
import { z } from "zod"

export const listDucksParameters = z.object({})

/**
 * The room's roster, in roster order, with each duck's one-line description. The duck port
 * parses each spec and skips an unreadable one rather than failing the call: the roster is the
 * room's, the spec is the duck's, and they can disagree while a duck is being edited (§3).
 */
export const listDucks: Tool = {
  name: "list_ducks",
  description: "Read the room's roster: the ducks you can call, and what each one is for.",
  parameters: listDucksParameters,
  afterCrash: "rerun",
  async execute(_args, ctx): Promise<ToolResult> {
    const roster = await ctx.services.ducks.roster(ctx.roomId)
    const lines = roster.map((duck) => {
      const head = duck.title ? `${duck.name} (${duck.id}) — ${duck.title}` : `${duck.name} (${duck.id})`
      return duck.description ? `- ${head}: ${duck.description}` : `- ${head}`
    })

    return { output: lines.length ? lines.join("\n") : "This room has no other ducks." }
  },
}

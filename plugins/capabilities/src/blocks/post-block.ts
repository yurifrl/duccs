import { CatalogBlockSchema, type MessagePart, type Tool } from "@duck/contracts"
import { z } from "zod"

export const postBlockParameters = z.object({
  /** One catalog block: `{ type: "text", text }`, or `{ type: "data-<name>", data: { … } }`. */
  block: z.unknown(),
})

export type ParsedBlock = { part: MessagePart } | { error: string }

function shape(raw: unknown): string {
  try {
    const text = JSON.stringify(raw)
    return text.length > 200 ? `${text.slice(0, 200)}…` : text
  } catch {
    return String(raw)
  }
}

/**
 * Turns one block into the part the room shows, or explains in one line what was wrong with
 * it. The contracts' block union is the same definition the renderers read, so a component
 * the catalog does not have is refused by the definition that would have rendered it (§6).
 */
export function parseBlock(raw: unknown): ParsedBlock {
  const parsed = CatalogBlockSchema.safeParse(raw)
  if (parsed.success) return { part: parsed.data }

  const reason = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "block"}: ${issue.message}`)
    .join("; ")
  return {
    error:
      `post_block needs one catalog block: {"type":"text","text":"…"} for prose, ` +
      `{"type":"data-<name>","data":{…}} for anything else. Got ${shape(raw)}. ${reason}`,
  }
}

/** The `post_block` tool: one catalog block in, the room's part out (§3, §5). */
export const postBlock: Tool = {
  name: "post_block",
  description:
    "Show one catalog block in the room: prose, a summary, table, stats, grid, code, diff, warning, " +
    'image, diagram, mermaid, slides, deck, video, source, surface, file or hidden strip. Send ' +
    '{"type":"text","text":"…"} for prose, {"type":"data-<name>","data":{…}} for anything else.',
  parameters: postBlockParameters,
  afterCrash: "rerun",
  async execute(args) {
    const { block } = postBlockParameters.parse(args)
    const parsed = parseBlock(block)
    if ("error" in parsed) return { output: parsed.error }
    return { output: `posted a ${parsed.part.type} block`, part: parsed.part }
  },
}

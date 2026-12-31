import { MARKDOWN_TAB_TYPE, TabSchema, type ToolContext } from "@duck/contracts"
import { z } from "zod"
import { newPageTitle } from "../page-title"

export const explainWriteParameters = z.object({
  text: z.string().min(1),
  title: z.string().trim().min(1).optional(),
  tabId: z.string().min(1).optional(),
})

/** Existing pages keep their chat metadata when their content changes. */
export async function writeMarkdownTab(
  ctx: ToolContext,
  { text, title, tabId }: z.infer<typeof explainWriteParameters>,
) {
  const engine = ctx.services.engine
  const id = tabId ?? `tab_${crypto.randomUUID()}`
  const held = tabId ? await engine.reader.document("tab", id) : undefined
  const page = TabSchema.safeParse(held?.body)
  if (tabId && (!page.success || page.data.id !== id || page.data.roomId !== ctx.roomId ||
    page.data.duckId !== ctx.duckId || page.data.type !== MARKDOWN_TAB_TYPE || page.data.surfaceId)) {
    return { output: "No matching markdown page owned by this duck in this chat." }
  }
  const name = newPageTitle(ctx, "markdown", title)
  if (!tabId && !name) return { output: "Give the new markdown page a title." }
  const body = TabSchema.parse({
    ...(page.data ?? { id, roomId: ctx.roomId, duckId: ctx.duckId, type: MARKDOWN_TAB_TYPE, ...name, pinned: false }),
    text,
  })
  await engine.commit({ conversation: ctx.conversationId, documents: [{ kind: "tab", id, body }] })
  const written = await engine.reader.document("tab", id)
  return { output: `wrote "${body.title}" as ${id} version ${written?.version}` }
}

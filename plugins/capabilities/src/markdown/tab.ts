import {
  MARKDOWN_TAB_TYPE,
  TabSchema,
  type StoredDocument,
  type ToolContext,
} from "@duck/contracts"
import { z } from "zod"

/**
 * A markdown tab's body (§6): the tab's own fields, and the text it holds. The tab
 * document is where a text tab's words live, and every write of it is a new version
 * of that document — the engine's counter, not a table this capability owns.
 *
 * `TabSchema` carries no `text`, so the body is read leniently: the tab fields are
 * validated and the text defaults to empty, which is what an untouched tab reads as.
 */
export const MarkdownTabSchema = TabSchema.extend({ text: z.string().default("") })
export type MarkdownTab = z.infer<typeof MarkdownTabSchema>

/** The duck's own markdown tab in this room, or a line saying why there is none (§6). */
export async function markdownTabOf(
  ctx: ToolContext,
): Promise<{ tab: MarkdownTab; document: StoredDocument } | { refusal: string }> {
  const { items } = await ctx.services.engine.reader.documents("tab")
  for (const document of items) {
    const tab = TabSchema.safeParse(document.body)
    if (!tab.success) continue
    if (tab.data.roomId !== ctx.roomId) continue
    if (tab.data.duckId !== ctx.duckId) continue
    if (tab.data.type !== MARKDOWN_TAB_TYPE) continue
    return { tab: MarkdownTabSchema.parse(document.body), document }
  }
  return {
    refusal:
      "This duck has no markdown tab in this room, so there is nothing to write. Its spec " +
      `needs "${MARKDOWN_TAB_TYPE}" among its tab types.`,
  }
}

/** Writes the tab's text as the next version of its document, and reports the version (§6). */
export async function writeMarkdownTab(
  ctx: ToolContext,
  found: { tab: MarkdownTab; document: StoredDocument },
  text: string,
): Promise<{ tabId: string; version: number }> {
  await ctx.services.engine.commit({
    conversation: ctx.conversationId,
    documents: [{ kind: "tab", id: found.document.id, body: { ...found.tab, text } }],
  })
  const written = await ctx.services.engine.reader.document("tab", found.document.id)
  return { tabId: found.document.id, version: written?.version ?? found.document.version + 1 }
}

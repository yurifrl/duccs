import type { PanelRow } from "../panel"
import { request, type Client } from "../request"

/** Show only the host's public prompt sections, without input, digest or tool arguments. */
export async function promptRows(client: Client, duckId: string, roomId: string | undefined, signal: AbortSignal): Promise<PanelRow[]> {
  const { sections, tools, estimate } = await request(client, "prompt.resolve", { duckId, roomId }, signal)
  const rows: PanelRow[] = [
    { text: "Saved prompt · public sections", tone: "heading" },
    { text: `Estimate  ${estimate.tokens} tokens · $${estimate.costUsd}` },
    { text: `Tools  ${tools.map(tool => tool.name).join(", ") || "none"}` },
  ]
  for (const section of sections) {
    rows.push({ text: section.source, tone: "author" }, { text: section.text })
  }
  return rows
}

/** Replay the saved version in the selected room, never a projected or unsaved spec. */
export async function replayRows(client: Client, duckId: string, roomId: string, changeId: string, signal: AbortSignal): Promise<PanelRow[]> {
  const { parts, tokens, costUsd } = await request(client, "replay.run", { duckId, roomId, changeId }, signal)
  const text = parts.flatMap(part => part.type === "text" && "text" in part ? [part.text] : [])
  return [
    { text: "Replay · no message posted", tone: "heading" },
    { text: `${tokens} tokens · $${costUsd}`, tone: "subtle" },
    ...text.map(text => ({ text })),
    ...(!text.length ? [{ text: "No public text in this replay" }] : []),
  ]
}

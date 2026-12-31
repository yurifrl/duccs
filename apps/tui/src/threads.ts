import type { Message } from "@duck/contracts"
import { field, link, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

export type Thread = { root: string; label: string }

export function preview(message: Message) {
  const body = message.parts.map(part => part.type === "text" && "text" in part ? part.text : `[${part.type}]`).join(" ")
  return `${message.author}  ${body.replace(/\s+/g, " ")}`
}

/** Browse the reader's history. Replies always address the original root, even on an older page. */
export function threadsPanel(history: () => readonly Message[], earlier: () => Promise<void> | undefined,
  more: () => boolean, reply: (thread: Thread) => void): Panel {
  let query = ""
  let root: string | undefined
  return {
    async load() {},
    pageKey: () => root ?? "",
    hints: () => root ? "Enter reply   Backspace threads   Esc chat" : "Enter open or search   Esc chat",
    key(key) { if (key === "backspace") root = undefined },
    rows() {
      const groups = new Map<string, Message[]>()
      for (const message of history()) {
        const id = message.threadRoot ?? message.id
        const group = groups.get(id) ?? []
        group.push(message)
        groups.set(id, group)
      }
      const rows: PanelRow[] = []
      const thread = root && groups.get(root)
      if (thread && root) {
        const target = { root, label: preview(thread[0]) }
        rows.push(link(`Reply to ${target.label.slice(0, 60)}`, () => reply(target)),
          link("‹ All threads", () => { root = undefined }))
        if (thread[0].id !== root) rows.push({ text: "Original message is earlier in history", tone: "subtle" })
        for (const message of thread) rows.push({ text: preview(message) })
      } else {
        rows.push(field("Search messages", query, text => { query = text.trim() }))
        for (const [id, messages] of Array.from(groups).reverse()) {
          const match = messages.find(message => preview(message).toLowerCase().includes(query.toLowerCase()))
          if (!match) continue
          const replies = messages.length - Number(messages[0].id === id)
          const suffix = replies ? `  ·  ${replies} ${replies === 1 ? "reply" : "replies"}` : ""
          rows.push(link(preview(match).slice(0, 120) + suffix, () => { root = id }))
        }
        if (rows.length === 1) rows.push({ text: query ? "No matches in loaded messages" : "No messages yet", tone: "subtle" })
      }
      if (more()) rows.push(link("Load earlier messages", earlier))
      return rows
    },
  }
}

export function activityPanel(client: Client, roomId: string): Panel {
  let rows: PanelRow[] = []
  return {
    async load(signal) {
      const { records } = await request(client, "reactions.list", { roomId }, signal)
      rows = records.filter(item => item.roomId === roomId).sort((a, b) => b.at - a.at).flatMap(item => [
        { text: `${item.duckId}  ·  ${item.status}  ·  ${new Date(item.at).toLocaleString()}`, tone: "author" as const },
        { text: `${item.why}  ·  ${item.tokens} tokens  ·  $${item.costUsd.toFixed(4)}` },
      ])
    },
    hints: () => "r refresh   Esc chat",
    rows: () => rows.length ? rows : [{ text: "No reactions yet", tone: "subtle" }],
  }
}

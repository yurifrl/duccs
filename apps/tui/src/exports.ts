import type { CommandPayloads, CommandReplies, Surface } from "@duck/contracts"
import { publishedPages } from "./pages"
import { confirm, link, type Panel, type PanelRow } from "./panel"
import type { Reader } from "./reader"
import { request, type Client } from "./request"
import { preview } from "./threads"

type Entry = Pick<CommandPayloads["save.run"], "kind" | "id" | "version">
type History = Pick<Reader, "conversation" | "hasEarlier" | "loadEarlier">

/** The user chooses an entry and a registered destination. Only the host resolves either one. */
export function exportPanel(client: Client, roomId: string, history: History): Panel {
  let signal: AbortSignal
  let targets: CommandReplies["save.targets"]["targets"] = []
  let pages: Surface[] = []
  let selected: { label: string; entry: Entry } | undefined
  let notice = ""

  function back() {
    selected = undefined
    notice = ""
  }

  function choice(label: string, entry: Entry) {
    return link(label, () => { selected = { label, entry }; notice = "" })
  }

  function destinations({ label, entry }: NonNullable<typeof selected>): PanelRow[] {
    const rows: PanelRow[] = [{ text: label, tone: "heading" }, { text: "Choose a destination on the host", tone: "subtle" }]
    if (notice) rows.push({ text: notice, tone: "warning" })
    for (const target of targets) {
      rows.push({ text: `${target.name}  ·  ${target.id}`, tone: "link",
        edit: confirm("SAVE", target.name, async () => {
          try {
            const result = await request(client, "save.run", { ...entry, roomId, target: target.id }, signal)
            back()
            notice = `Saved to ${result.path}`
          } catch (error) {
            if (signal.aborted) throw error
            notice = "Save unconfirmed. Check the host destination and refresh before retrying."
          }
        }, () => { notice = "Export cancelled" }) })
    }
    rows.push(link("‹ Choose another entry", back))
    return rows
  }

  return {
    async load(lifetime) {
      back()
      signal = lifetime
      const [available, published] = await Promise.all([
        request(client, "save.targets", {}, signal), publishedPages(client, roomId, signal),
      ])
      targets = available.targets
      pages = published
    },
    pageKey: () => selected?.entry.id ?? "",
    hints: () => selected ? "Enter destination   Backspace entries   Esc chat" : "Enter select   r refresh   Esc chat",
    key(key) { if (key === "backspace") back() },
    rows() {
      if (!targets.length) return [{ text: "No export destinations registered on this host", tone: "subtle" }]
      if (selected) return destinations(selected)
      const rows: PanelRow[] = []
      if (notice) rows.push({ text: notice, tone: "author" })
      for (const page of pages) rows.push(choice(`Page  ·  ${page.title}  ·  v${page.version}`,
        { kind: "surface", id: page.id, version: page.version }))
      for (const message of history.conversation.slice().reverse()) {
        if (message.roomId === roomId) rows.push(choice(preview(message).slice(0, 120), { kind: "message", id: message.id }))
      }
      if (history.hasEarlier) rows.push(link("Load earlier messages", () => history.loadEarlier()))
      return rows.length ? rows : [{ text: "No messages or published pages in this room", tone: "subtle" }]
    },
  }
}

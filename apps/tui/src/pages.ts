import type { CommandPayloads, CommandReplies, Surface } from "@duck/contracts"
import { confirm, field, link, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

type Page = NonNullable<CommandReplies["tab.list"]["pages"]>[number]
type Publication = CommandReplies["surface.read"]

export async function publishedPages(client: Client, roomId: string, signal: AbortSignal) {
  const { surfaces } = await request(client, "surface.list", { roomId }, signal)
  return surfaces.filter(item => item.roomId === roomId && !item.draft)
}

/** Tab revisions protect title/pin changes. The publication version protects comments and actions. */
export function pagesPanel(client: Client, roomId: string, changed: () => Promise<void>): Panel {
  let signal: AbortSignal
  let pages: Page[] = []
  let published: Surface[] = []
  let page: Page | undefined
  let read: Publication | undefined
  let notice = ""

  function back() {
    page = read = undefined
    notice = ""
  }

  async function open(tab?: Page, surface?: Surface) {
    const surfaceId = surface?.id ?? tab?.surfaceId
    const selected = published.find(item => item.id === surfaceId)
    const publication = selected && await request(client, "surface.read", {
      roomId, surfaceId: selected.id, version: selected.version,
    }, signal)
    if (publication) {
      const { surface: current } = publication
      if (current.roomId !== roomId || current.id !== selected?.id || current.version !== selected.version || current.draft) {
        throw new Error("Page changed")
      }
    }
    page = tab
    read = publication
  }

  async function update(change: CommandPayloads["page.update"]["change"]) {
    if (!page) return
    await request(client, "page.update", { roomId, tabId: page.id, expectedVersion: page.version, change }, signal)
    await changed()
  }

  function interactions({ surface, elementIds, actions }: Publication): PanelRow[] {
    const ref = { roomId, surfaceId: surface.id, version: surface.version }
    const rows: PanelRow[] = [{ text: `${surface.title}  ·  v${surface.version}`, tone: "heading" }]
    if (!elementIds.length) rows.push({ text: "No interactive elements on this page", tone: "subtle" })
    for (const elementId of elementIds) {
      rows.push(field(`Comment on ${elementId}`, "", async value => {
        const text = value.trim()
        if (!text) throw new Error("Empty comment")
        await request(client, "surface.comment", { ...ref, elementId, text }, signal)
        await changed()
      }))
    }
    for (const action of actions ?? []) {
      if (!elementIds.includes(action.elementId)) continue
      const title = `${action.name} on ${action.elementId}`
      rows.push({ text: `Run ${title}`, tone: "link", edit: confirm("RUN", title, async () => {
        await request(client, "surface.action", { ...ref, ...action }, signal)
        await changed()
      }, () => { notice = "Cancelled" }) })
    }
    return rows
  }

  return {
    async load(lifetime) {
      back()
      signal = lifetime
      const [tabs, surfaces] = await Promise.all([
        request(client, "tab.list", { roomId }, signal), publishedPages(client, roomId, signal),
      ])
      pages = (tabs.pages ?? []).filter(tab => tab.roomId === roomId)
      published = surfaces
    },
    pageKey: () => page?.id ?? read?.surface.id ?? "",
    hints: () => page || read ? "Enter select   Backspace pages   Esc chat" : "Enter manage page   Esc chat",
    key(key) { if (key === "backspace") back() },
    rows() {
      const rows: PanelRow[] = []
      if (!page && !read) {
        const linked = new Set(pages.map(tab => tab.surfaceId))
        for (const tab of pages) rows.push(link(`${tab.pinned ? "Pinned  ·  " : ""}${tab.title}`, () => open(tab)))
        for (const item of published) if (!linked.has(item.id)) rows.push(link(item.title, () => open(undefined, item)))
        return rows.length ? rows : [{ text: "No pages to manage yet", tone: "subtle" }]
      }
      rows.push(link("‹ All pages", back))
      if (notice) rows.push({ text: notice, tone: "warning" })
      if (page) rows.push(field("Rename", page.title, title => update({ title: title.trim() })),
        link(page.pinned ? "Unpin page" : "Pin page", () => update({ pinned: !page?.pinned })))
      return read ? rows.concat(interactions(read)) : rows
    },
  }
}

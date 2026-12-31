import type { Room } from "@duck/contracts"
import { wrap } from "./cells"
import type { Row } from "./document"
import type { Panel, PanelEdit, PanelRow } from "./panel"
import { request, type Client } from "./request"
import type { Frame, Size } from "./screen"

/** Keep actions on their original logical row, including when the text spans several lines. */
export class Controls {
  private page?: string
  private index = 0
  private line = 0
  private visible: { row: Row; index: number }[] = []
  private options: PanelRow[] = []
  private lifetime = new AbortController()
  private loading = true
  private error = ""

  constructor(readonly name: string, private readonly panel: Panel) {}

  close() { this.lifetime.abort() }

  async load() {
    this.close()
    const { signal } = this.lifetime = new AbortController()
    this.loading = true
    this.error = ""
    try {
      await this.panel.load(signal)
    } catch {
      if (!signal.aborted) this.error = `${this.name} unavailable · r retry`
    } finally {
      if (!signal.aborted) this.loading = false
    }
  }

  frame(base: Frame, size: Size): Frame {
    const page = this.panel.pageKey?.()
    if (page !== this.page) {
      this.page = page
      this.index = this.line = 0
    }
    this.options = this.loading || this.error ? [] : this.panel.rows()
    this.visible = this.options.flatMap(({ text, tone }, index) =>
      Array.from(wrap(text, size.columns), text => ({ row: { text, tone: tone ?? "body" }, index })))
    this.index = Math.max(0, Math.min(this.index, this.options.length - 1))
    const first = Math.max(0, this.visible.findIndex(item => item.index === this.index))
    const focus = this.visible[first + this.line]?.index === this.index ? first + this.line : first
    const rows = this.visible.map(item => item.row)
    const top = Math.max(0, Math.min(rows.length - size.lines, focus - Math.floor(size.lines / 2)))
    const preview = size.context && base.section === "Chat" ? base.rows.slice(-size.lines)
      .flatMap(({ text, tone }) => Array.from(wrap(text, size.context - 3), text => ({ text, tone }))) : undefined
    const side = preview && [{ text: "CHAT", tone: "author" as const }, ...preview.slice(1 - size.lines)]
    return {
      ...base, section: this.name, rows, top, focus, side,
      hints: this.loading || this.error ? "Esc back" : this.panel.hints(),
      notice: this.error, count: this.loading ? "Loading…" : "↑ ↓ move   Enter select   Esc chat   r reload",
    }
  }

  /** Cursor movement never starts a request or locks out the next keystroke. */
  move(key: string) {
    if (!this.visible.length) return false
    const step = new Map([["up", -1], ["k", -1], ["down", 1], ["j", 1], ["g", -Infinity], ["G", Infinity]]).get(key)
    if (step !== undefined) {
      const current = this.visible.findIndex(item => item.index === this.index) + this.line
      const next = Math.max(0, Math.min(this.visible.length - 1, current + step))
      this.index = this.visible[next]?.index ?? 0
      this.line = next - this.visible.findIndex(item => item.index === this.index)
      return true
    }
    return false
  }

  async key(key: string, edit: (field: PanelEdit) => void) {
    if (key === "r") return this.load()
    if (this.loading || this.error) return
    const selected = this.options[this.index]
    if (key === "return" && selected?.edit) return edit(selected.edit)
    if (key === "return" && selected?.select) return selected.select()
    return this.panel.key?.(key, this.index)
  }
}

/** Creating an empty chat never opts in a duck the person didn't select. */
export function newRoom(client: Client, open: (room: Room) => Promise<void>): Panel {
  let ducks: { id: string; name: string }[] = []
  const members = new Set<string>()
  return {
    async load(signal) {
      ducks = (await request(client, "duck.list", {}, signal)).ducks
    },
    hints: () => "Enter choose ducks or name the room   Esc cancel",
    rows: () => [
      { text: "+ Name and create room", tone: "link", edit: {
        label: "New room name", value: "",
        async submit(text) {
          const name = text.trim()
          if (!name) throw new Error("Name required")
          const room = await request(client, "room.create", { name, duckIds: [...members] })
          await open(room)
        },
      } },
      { text: `Invite ducks · ${members.size} selected`, tone: "heading" },
      ...ducks.map(({ id, name }) => ({
        text: `[${members.has(id) ? "x" : " "}] ${name}  ·  ${id}`,
        select() { if (!members.delete(id)) members.add(id) },
      })),
    ],
  }
}

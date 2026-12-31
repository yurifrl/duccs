import {
  tabsInOrder, type Message,
  type OperationClient, type Room, type Surface, type SurfaceReadReply, type Tab,
} from "@duck/contracts"
import { shortcuts, type Shortcuts } from "./shortcuts"
import { Document, type Place, type Row } from "./document"
import { request } from "./request"
import type { Views } from "./views"
import type { Frame, Size } from "./screen"

const pageSize = 50
const maxHistory = 12
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`

// Wrapped continuations share a control. Reflow preserves its ordinal within the document.
function controls(rows: Row[]) {
  return rows.flatMap((row, i) => row.action && rows[i - 1]?.action !== row.action ? [i] : [])
}

interface Position {
  row: number
  ordinal?: number
}

interface Page {
  read: SurfaceReadReply
  versions: number[]
  previous: Position
}

/** One window, one current intent. A room switch, refresh or disconnect retires all older replies. */
export class Reader {
  private rooms: Room[] = []
  private room?: Room
  private messages: Message[] = []
  private activity: Frame["activity"]
  private tabs: Tab[] = []
  private published = new Map<string, Surface>()
  private more = false
  private pages = false
  private history: Page[] = []
  private expanded = new Set<string>()
  private pending?: AbortController
  private notice = ""
  private closed = false
  private rows: Row[] = []
  private cursor = 0
  private top = 0
  private help = false
  private savedCursor: Position = { row: 0 }
  private firstControl = true
  private missingChat = false
  private missingPages = false

  constructor(
    private readonly client: Pick<OperationClient, "invoke">,
    private readonly views: Views,
    private size: Size,
    private readonly paint: (frame: Frame) => void,
    private readonly keys: () => Shortcuts = shortcuts,
  ) {}

  private epoch?: number
  private syncing?: AbortController

  get logEpoch() { return this.epoch }
  get conversation(): readonly Message[] { return this.messages }
  get hasEarlier() { return this.more }
  loadEarlier() { return this.nextMessages() }

  private async load(task: (signal: AbortSignal) => Promise<void>) {
    this.syncing?.abort()
    this.pending?.abort()
    const request = this.pending = new AbortController()
    this.notice = "Reading…"
    this.draw()
    try {
      await task(request.signal)
      if (!request.signal.aborted) this.notice = ""
    } catch {
      if (!request.signal.aborted) this.notice = "Content unavailable or incompatible · r refresh"
    } finally {
      if (request === this.pending) {
        this.pending = undefined
        request.abort()
        this.layout()
      }
    }
  }

  private reset() {
    this.syncing?.abort()
    this.epoch = undefined
    this.activity = undefined
    this.messages = []
    this.tabs = []
    this.more = this.pages = this.help = false
    this.missingChat = this.missingPages = false
    this.firstControl = true
    this.published.clear()
    this.history = []
    this.expanded.clear()
    this.top = this.cursor = 0
    this.rows = []
  }

  private async roomContent(roomId: string, signal: AbortSignal) {
    const [log, pages, tabs] = await Promise.allSettled([
      request(this.client, "message.list", { roomId, tail: true, limit: pageSize }, signal),
      request(this.client, "surface.list", { roomId }, signal),
      request(this.client, "tab.list", { roomId }, signal),
    ])
    signal.throwIfAborted()
    this.missingChat = log.status === "rejected"
    this.missingPages = pages.status === "rejected" || tabs.status === "rejected"
    if (log.status === "fulfilled") {
      this.epoch = log.value.logEpoch
      this.messages = log.value.messages.filter(m => m.roomId === roomId)
      this.activity = log.value.activity
      this.more = log.value.messages.length === pageSize
    }
    if (pages.status === "fulfilled") {
      this.published = new Map(pages.value.surfaces.filter(s => s.roomId === roomId).map(s => [s.id, s]))
    }
    if (tabs.status === "fulfilled") {
      this.tabs = tabsInOrder(tabs.value.tabs.filter(t => t.roomId === roomId && !t.surfaceId))
    }
  }

  refresh() {
    const keep = this.room?.id
    this.reset()
    return this.load(async signal => {
      const { rooms } = await request(this.client, "room.list", {}, signal)
      signal.throwIfAborted()
      this.rooms = rooms
      this.room = rooms.find(r => r.id === keep) ?? rooms[0]
      if (this.room) await this.roomContent(this.room.id, signal)
    })
  }

  openRoom(room: Room) {
    this.room = room
    return this.refresh()
  }

  /** Coalesce background reads and retire them on navigation or an explicit refresh. */
  async sync(force = false) {
    const roomId = this.room?.id
    if (this.closed || !roomId || this.pending || (this.syncing && !force)) return
    this.syncing?.abort()
    const controller = this.syncing = new AbortController()
    const { signal } = controller
    try {
      const log = await request(this.client, "message.list", { roomId, tail: true, limit: pageSize }, signal)
      signal.throwIfAborted()
      const recent = log.messages.filter(m => m.roomId === roomId)
      const same = this.epoch === log.logEpoch && !this.missingChat
      if (same && !force && JSON.stringify(recent) === JSON.stringify(this.messages.slice(-pageSize))) {
        // A turn can start or settle without appending a message.
        if (this.notice || JSON.stringify(this.activity) !== JSON.stringify(log.activity)) {
          this.activity = log.activity
          this.notice = ""
          this.draw()
        }
        return
      }
      const overlap = same ? this.messages.findIndex(message => message.id === recent[0]?.id) : -1
      const pages = await request(this.client, "surface.list", { roomId }, signal).catch(() => undefined)
      signal.throwIfAborted()
      if (pages) this.published = new Map(pages.surfaces.filter(s => s.roomId === roomId).map(s => [s.id, s]))
      if (!same) this.expanded.clear()
      this.epoch = log.logEpoch
      this.activity = log.activity
      this.messages = overlap > 0 ? this.messages.slice(0, overlap).concat(recent) : recent
      if (overlap <= 0) this.more = recent.length === pageSize
      this.missingChat = false
      this.notice = ""
      this.layout()
    } catch {
      if (!signal.aborted) {
        this.activity = []
        this.notice = "Chat refresh unavailable · r retry"
        this.draw()
      }
    } finally {
      if (this.syncing === controller) this.syncing = undefined
    }
  }

  changeRoom(step: number) {
    const count = this.rooms.length
    if (!count || !this.room) return
    const room = this.rooms[(this.rooms.indexOf(this.room) + step + count) % count]
    this.reset()
    this.room = room
    return this.load(signal => this.roomContent(room.id, signal))
  }

  private nextMessages() {
    const roomId = this.room?.id
    const before = this.messages[0]?.id
    if (!this.more || !roomId || !before) return
    return this.load(async signal => {
      const { messages, logEpoch } = await request(this.client, "message.list", { roomId, before, limit: pageSize }, signal)
      signal.throwIfAborted()
      if (logEpoch !== this.epoch) throw new Error("Room history changed")
      this.messages.unshift(...messages.filter(m => m.roomId === roomId))
      this.cursor = this.top = 0
      this.more = messages.length === pageSize
    })
  }

  private inspect({ surfaceId, version }: Place, replacing?: Page) {
    const roomId = this.room?.id
    if (!roomId || !this.published.has(surfaceId)) return
    const previous = this.history.filter(item => item !== replacing)
    if (previous.length >= maxHistory || previous.some(({ read: { surface } }) => surface.id === surfaceId && surface.version === version)) {
      this.notice = "Nested or repeated reference · Esc back"
      return this.draw()
    }
    return this.load(async signal => {
      const [read, versions] = await Promise.all([
        request(this.client, "surface.read", { roomId, surfaceId, version }, signal),
        replacing?.versions ?? request(this.client, "surface.versions", { roomId, surfaceId }, signal).then(reply => reply.versions
          .filter(s => s.id === surfaceId && s.roomId === roomId).map(s => s.version).sort((a, b) => a - b)),
      ])
      signal.throwIfAborted()
      const s = read.surface
      if (s.roomId !== roomId || s.id !== surfaceId || s.version !== version || s.draft || !versions.includes(version)) {
        throw new Error("Unpublished reference")
      }
      this.history = [...previous, { read, versions, previous: replacing?.previous ?? this.position() }]
      this.cursor = this.top = 0
      this.firstControl = true
    })
  }

  private layout(focusOrdinal?: number) {
    const { leader, newRoomShortcut, inviteShortcut, paletteShortcut } = this.keys()
    const doc = new Document(this.size.columns, this.views, this.expanded, this.published)
    const page = this.history.at(-1)
    if (this.help) {
      doc.line("Keyboard", "author")
      for (const hint of [
        "i   Write a message · Esc to navigate",
        "Enter sends · Ctrl+j newline · Ctrl+u drop last reference",
        "@   Mention a duck · /files attach a file",
        `${leader}   Show all shortcuts`,
        `${paletteShortcut}, F1 or :   Search commands and rooms`,
        `${newRoomShortcut}   Create a room`,
        `${inviteShortcut}   Invite ducks and manage this room`,
        "j/k or arrows   Move", "g/G   First / last line", "Space / PgUp   Page down / up",
        "Tab   Chat / pages", "Enter   Inspect or expand", "e   Fold or unfold", "v   Toggle diff",
        "[ ]   Older / newer version", "Esc   Back", "n   Load more messages", "r   Refresh rooms", "q   Quit",
      ]) doc.line(hint)
    } else if (!this.room) {
      doc.line("No rooms yet", "heading")
      doc.line(`${newRoomShortcut}   Create a room and choose its ducks.`, "subtle")
    } else if (page) {
      doc.surface(page.read)
    } else if (this.pages) {
      for (const s of this.published.values()) doc.reference({ surfaceId: s.id, version: s.version })
      for (const tab of this.tabs) {
        doc.line(tab.title, "author")
        if (tab.text !== undefined) doc.line(tab.text)
        else doc.line("Available in the browser", "subtle")
      }
      if (this.missingPages) doc.line("Some pages unavailable · r refresh", "warning")
      else if (!doc.rows.length) doc.line("No published pages", "subtle")
    } else {
      if (this.more) doc.line("[n] Load earlier messages", "link")
      for (const message of this.messages) doc.message(message)
      if (this.missingChat) doc.line("Messages unavailable · r refresh", "warning")
      else if (!this.messages.length) doc.line("No messages yet", "subtle")
    }
    this.rows = doc.rows
    if (this.firstControl && !this.pending) {
      this.cursor = Math.max(0, this.rows.slice(0, this.size.lines).findIndex(row => row.action))
      this.firstControl = false
    } else if (focusOrdinal !== undefined) {
      this.cursor = controls(this.rows)[focusOrdinal] ?? this.cursor
    }
    this.draw()
  }

  private draw() {
    if (this.closed) return
    const visible = Math.max(1, this.size.lines)
    this.cursor = Math.max(0, Math.min(this.rows.length - 1, this.cursor))
    this.top = Math.max(0, Math.min(this.rows.length - visible, this.cursor, Math.max(this.top, this.cursor - visible + 1)))
    const page = this.history.at(-1)
    const pageNames = [...this.published.values(), ...this.tabs].map(p => p.title)
    const section = this.help ? "Keyboard" : page ? "Page" : this.pages ? "Pages" : "Chat"
    const hints = this.help ? "Esc back"
      : page ? "[ ] versions  Esc back  ? keys"
      : `${this.keys().commandHint}  j/k move  Tab views  ? keys  r refresh`
    this.paint({ rooms: this.rooms, room: this.room, section, rows: this.rows, top: this.top, focus: this.cursor,
      count: `${count(this.messages.length, "message")}  ·  ${count(pageNames.length, "page")}${this.more ? "  ·  n more" : ""}`,
      pageNames, hints, notice: this.notice, activity: this.activity })
  }

  private position(): Position {
    const action = this.rows[this.cursor]?.action
    const ordinal = action && controls(this.rows).findIndex(i => this.rows[i].action === action)
    return { row: this.cursor, ordinal }
  }

  resize(size: Size) {
    if (this.closed) return
    this.size = size
    this.layout(this.position().ordinal)
  }

  private activate(key: string) {
    const requested = key === "e" ? "fold" : key === "v" ? "diff" : undefined
    if (requested && this.rows[this.cursor]?.action?.kind !== requested) {
      const visible = this.rows.slice(this.top, this.top + this.size.lines)
      const matches = (row: Row) => row.action?.kind === requested
      const row = visible.slice(this.cursor - this.top).find(matches) ?? visible.find(matches)
      if (!row) return
      this.cursor = this.top + visible.indexOf(row)
    }
    const action = this.rows[this.cursor]?.action
    if (!action) return
    if (action.kind === "inspect") return this.inspect(action.place)
    if (!this.expanded.delete(action.key)) this.expanded.add(action.key)
    this.layout()
  }

  private back() {
    const prior = this.help ? this.savedCursor : this.history.pop()?.previous
    this.help = false
    if (prior) {
      this.cursor = prior.row
      return this.layout(prior.ordinal)
    }
    this.pages = false
    this.firstControl = true
    this.top = this.cursor = 0
    this.layout()
  }

  private move(key: string) {
    const step = Math.max(1, this.size.lines - 1)
    const moves = new Map([
      ["j", 1], ["down", 1], ["k", -1], ["up", -1], ["pageup", -step], ["pagedown", step],
      ["space", step], ["g", -this.rows.length], ["G", this.rows.length],
    ])
    this.cursor += moves.get(key) ?? 0
    this.draw()
  }

  private cancel() {
    this.pending?.abort()
    this.pending = undefined
    this.notice = "Read cancelled · r refresh"
    this.layout()
  }

  section(pages: boolean) {
    this.syncing?.abort()
    this.pending?.abort()
    this.pending = undefined
    this.notice = ""
    this.help = false
    this.history = []
    this.pages = pages
    this.firstControl = true
    this.top = this.cursor = 0
    this.layout()
  }

  async key(key: string) {
    if (this.closed) return
    if (this.help) return key === "?" || key === "escape" ? this.back() : this.move(key)
    if (key === "r") return this.refresh()
    if (this.pending) return key === "escape" ? this.cancel() : undefined
    this.notice = ""
    if (key === "escape") return this.back()
    if (key === "?") {
      this.help = true
      this.savedCursor = this.position()
      this.cursor = 0
      return this.layout()
    }
    if (key === "tab") return this.section(!this.pages)
    const page = this.history.at(-1)
    if (page && (key === "[" || key === "]")) {
      const { id, version } = page.read.surface
      const next = page.versions[page.versions.indexOf(version) + (key === "[" ? -1 : 1)]
      if (next !== undefined) return this.inspect({ surfaceId: id, version: next }, page)
    }
    if (key === "n" && !page && !this.pages) return this.nextMessages()
    if (key === "return" || key === "e" || key === "v") return this.activate(key)
    this.move(key)
  }

  close() {
    this.closed = true
    this.pending?.abort()
    this.reset()
  }
}

import type {
  CatalogBlock, Message, MessagePart, StoredMessageRef, Surface, SurfaceReadReply, SurfaceRefBlock,
} from "@duck/contracts"
import { YOU_AUTHOR, type DeliveryStatus } from "@duck/contracts"
import type { Views } from "./views"
import { fit, safeText, wrap } from "./cells"

export type Place = SurfaceRefBlock["data"]
export type Action = { kind: "fold" | "diff"; key: string } | { kind: "inspect"; place: Place }
export interface Row {
  text: string
  tone: "body" | "subtle" | "heading" | "author" | "warning" | "code" | "link" | "add" | "del"
  action?: Action
}

// Only public outcomes belong in the transcript. Live progress belongs to the composer.
const noReply: Record<Exclude<DeliveryStatus, "pending" | "replied">, string> = {
  silent: "Finished without a reply",
  blocked: "Delivery blocked",
  busy: "Too busy to answer",
  revoked: "Access revoked",
  interrupted: "Reply interrupted",
  failed: "Could not answer",
}

interface Context {
  diffLine: Views["diffLine"]
  columns: number
  key: string
  open: boolean
  line(text: string, tone?: Row["tone"], action?: Action): void
  children(parts: MessagePart[]): void
  reference(place: Place): void
}

type Native = { [K in CatalogBlock["type"]]?: (part: Extract<CatalogBlock, { type: K }>, ctx: Context) => void | false }

/** Native views handle interaction or use the available cell width. Other content uses its owner's alternative. */
const native: Native = {
  text: (part, ctx) => ctx.line(part.text),
  "data-hidden": ({ data }, ctx) => {
    ctx.line(`${ctx.open ? "▾" : "▸"} ${data.title}  [e]`, "link", { kind: "fold", key: ctx.key })
    if (ctx.open) ctx.children(data.wraps)
    else if (data.promise) ctx.line(data.promise, "subtle")
  },
  "data-surface": ({ data }, ctx) => ctx.reference(data),
  "data-edit": ({ data }, ctx) => {
    ctx.line(`${ctx.open ? "▾" : "▸"} ${data.file}  ${data.stat}  [v]`, "link", { kind: "diff", key: ctx.key })
    if (data.title) ctx.line(data.title, "heading")
    if (data.blurb) ctx.line(data.blurb)
    if (!ctx.open) return
    for (const hunk of data.hunks) {
      const { kind } = hunk
      ctx.line(ctx.diffLine(hunk), kind === "add" || kind === "del" ? kind : "code")
    }
  },
  "data-table": ({ data: { columns, rows } }, ctx) => {
    const cells = [columns, ...rows]
    const widths = columns.map(() => 0)
    let aligned = columns.length > 0
    for (const row of cells) {
      if (row.length !== columns.length) aligned = false
      row.forEach((cell, i) => {
        if (cell.includes("\n")) aligned = false
        widths[i] = Math.max(widths[i] ?? 0, Bun.stringWidth(safeText(cell)))
      })
    }
    if (!aligned || widths.reduce((n, w) => n + w + 2, -2) > ctx.columns) return false
    cells.forEach((row, i) => ctx.line(row.map((v, j) => fit(v, widths[j])).join("  "), i ? "code" : "heading"))
  },
}

/** A discriminated part indexes the matching entry. The full catalog is never converted into terminal types. */
function renderNative<K extends CatalogBlock["type"]>(part: Extract<CatalogBlock, { type: K }>, ctx: Context) {
  const draw = native[part.type as K]
  return draw !== undefined && draw(part, ctx) !== false
}

/** How each kind of reference reads under a message. A surface has its own block, so it adds no line. */
const refLines: { [K in StoredMessageRef["kind"]]: (ref: Extract<StoredMessageRef, { kind: K }>) => string | undefined } = {
  file: ref => `↗ ${ref.id}`,
  duck: ref => `@${ref.id}`,
  surface: () => undefined,
  picture: ref => `picture · ${ref.name}`,
}

function refLine<K extends StoredMessageRef["kind"]>(ref: Extract<StoredMessageRef, { kind: K }>) {
  return refLines[ref.kind as K](ref)
}

const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })

/** A fresh, side-effect-free layout pass. Only explicit user navigation can read another document. */
export class Document {
  readonly rows: Row[] = []
  private indent = 0

  constructor(
    private readonly width: number,
    private readonly views: Views,
    private readonly expanded: ReadonlySet<string>,
    private readonly published: ReadonlyMap<string, Surface>,
  ) {}

  private get gutter() { return this.indent ? "│ " + "  ".repeat(Math.min(4, this.indent - 1)) : "" }

  line(text: string, tone: Row["tone"] = "body", action?: Action) {
    const prefix = this.gutter
    for (const cell of wrap(text, this.width - prefix.length)) {
      this.rows.push({ text: prefix + cell, tone, action })
    }
  }

  private nested(draw: () => void) {
    if (this.indent >= 12) return this.line("Further nesting unavailable", "warning")
    this.indent++
    try { draw() } finally { this.indent-- }
  }

  reference(place: Place) {
    const surface = this.published.get(place.surfaceId)
    if (!surface || surface.version < place.version) return this.line(`Surface · v${place.version} unavailable`, "subtle")
    const name = place.version === surface.version ? surface.title : surface.renderer
    this.line(`↗ ${name || "Surface"} · v${place.version}  [Enter]`, "link", { kind: "inspect", place })
  }

  private part(part: MessagePart, key: string) {
    if ("state" in part) return this.line(`${part.type.slice(5)} · ${part.state}`, "subtle")
    const start = this.rows.length
    try {
      if (renderNative(part, {
        key, diffLine: this.views.diffLine, columns: this.width - this.gutter.length, open: this.expanded.has(key),
        line: this.line.bind(this), reference: this.reference.bind(this),
        children: parts => this.nested(() => parts.forEach((child, i) => this.part(child, `${key}/${i}`))),
      })) return
    } catch {
      this.rows.length = start
    }
    try {
      const simple = this.views.alternative(part)
      if (simple?.text.trim()) return this.line(simple.text, "body")
    } catch {
      // A plugin error can contain source bytes. Keep it off the terminal.
    }
    this.line(`${part.type} · view unavailable`, "warning")
  }

  message(message: Message) {
    const stamp = Number.isNaN(new Date(message.at).getTime()) ? "" : time.format(message.at)
    if (this.rows.length) this.line("")
    this.line(`${message.threadRoot ? "↳ " : ""}${message.author}  ${stamp}`, "author")
    const key = JSON.stringify([message.roomId, message.id])
    message.parts.forEach((part, i) => this.nested(() => this.part(part, `${key}/${i}`)))
    for (const ref of message.refs ?? []) {
      const line = refLine(ref)
      if (line) this.line(`  ${line}`, "link")
    }
    if (message.author !== YOU_AUTHOR || !message.deliveries) return
    if (!message.deliveries.length) this.line("  No duck received this message.", "warning")
    for (const { duckId, status } of message.deliveries) {
      if (status === "pending" || status === "replied") continue
      this.line(`  @${duckId} · ${noReply[status]}`, status === "silent" ? "subtle" : "warning")
    }
  }

  surface({ surface, source }: SurfaceReadReply) {
    this.line(`${surface.title} · v${surface.version}`, "author")
    this.line(`${surface.renderer}   /   ${surface.ownerDuckId}`, "subtle")
    this.line("")
    const view = this.views.surfaces.get(surface.renderer)
    const start = this.rows.length
    try {
      view?.visit(source, {
        leaf: (id, part) => this.part(part, JSON.stringify([surface.roomId, surface.id, surface.version, id])),
        layout: (_, name, props, children) => {
          if (props.tone === "danger") this.line("Warning", "warning")
          if (props.title) this.line(props.title, "heading")
          if (props.detail) this.line(props.detail, "subtle")
          this.nested(children)
          if (name === "section" || name === "card") this.line("")
        },
        unavailable: () => this.line("Element unavailable", "warning"),
      }, surface.frame)
    } catch {
      this.rows.length = start
    }
    if (start === this.rows.length) this.line("Surface view unavailable", "warning")
  }
}

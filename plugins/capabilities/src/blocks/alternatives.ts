import { type CatalogBlock, type TextPart, videoClock } from "@duck/contracts"

// Disclosure, surface reads and plain text stay with the client. The rest can
// be described using only the validated block, even if the author lost a grant.
type DescribedBlock = Exclude<CatalogBlock, { type: "text" | "data-hidden" | "data-surface" }>
type Data = { [Part in DescribedBlock as Part["type"]]: Part["data"] }
type Block<K extends keyof Data> = { [P in K]: { type: P; data: Data[P] } }[K]

function text(...lines: (string | undefined)[]): TextPart {
  return { type: "text", text: lines.filter((line) => line !== undefined).join("\n") }
}

function diagram({ nodes, edges }: Data["data-diagram"]): TextPart {
  const labels = new Map(nodes.map(({ id, label }) => [id, label || id]))
  const isolated = new Set(labels.keys())
  const lines: string[] = []
  // Never infer links from node order. A flat list also handles cycles.
  for (const { from, to, label } of edges) {
    const start = labels.get(from)
    const end = labels.get(to)
    if (start === undefined || end === undefined) continue
    isolated.delete(from)
    isolated.delete(to)
    lines.push(`${start}${label ? ` · ${label}` : ""} → ${end}`)
  }
  for (const id of isolated) lines.push(`• ${labels.get(id)}`)
  return text(lines.join("\n") || "Diagram · no description supplied")
}

const signs = { add: "+", del: "-", hunk: "@@", ctx: " " }

export function diffLine({ kind, text }: Data["data-edit"]["hunks"][number]): string {
  const sign = signs[kind]
  return text.startsWith(sign) ? text : `${sign} ${text}`
}

export const blockAlternatives: { [K in keyof Data]: (part: Block<K>) => TextPart } = {
  "data-summary": ({ data }) => text(data.title, data.items.map((item) => `• ${item}`).join("\n")),
  "data-table": ({ data: { rows, columns } }) => {
    const labels = columns.map((column) => column.trim())
    if (!rows.length) return text(labels.filter(Boolean).join(" · "))
    const records = rows.map((row) =>
      row.map((cell, i) => labels[i] ? `${labels[i]}: ${cell}` : cell).join("\n"),
    )
    return text(records.join("\n\n"))
  },
  "data-grid": ({ data }) => text(data.items.map(({ title, detail }) => `${title} · ${detail}`).join("\n")),
  "data-stats": ({ data }) => text(data.items.map(({ label, value }) => `${label} · ${value}`).join("\n")),
  "data-warning": ({ data }) => text([data.level.toUpperCase(), data.title].filter(Boolean).join(" · "), data.text),
  "data-code": ({ data }) => text(
    [data.file, data.lang].filter(Boolean).join(" · ") || undefined,
    data.lines.join("\n"),
    data.notes?.map((note) => `Line ${note.line} · ${note.text}`).join("\n"),
  ),
  "data-edit": ({ data }) => text(
    `${data.file} · ${data.stat}`, data.title, data.blurb,
    data.hunks.map(diffLine).join("\n"),
  ),
  "data-image": ({ data }) => {
    const descriptions = new Set([data.alt?.trim(), data.caption?.trim()].filter(Boolean))
    return text(`Image · ${[...descriptions].join("\n") || "no description supplied"}`)
  },
  "data-diagram": ({ data }) => diagram(data),
  "data-mermaid": ({ data }) => text("Mermaid", data.source),
  "data-slides": ({ data }) => text(
    `${data.deck} · ${data.slide}/${data.total}`, data.kicker, data.title, data.foot, "Slide controls unavailable",
  ),
  "data-deck": ({ data }) => text(
    `${data.title} · ${data.progress}`, data.question, data.chips.join(" · "), "Answers unavailable",
  ),
  "data-video": ({ data }) => text(`${data.title} · ${data.provider} · ${videoClock(data.duration)}`, "Playback unavailable"),
  "data-source": ({ data }) => text(
    `${data.domain}${data.path ?? ""}`, data.head, data.quote, data.code?.join("\n"), data.foot,
  ),
  file: ({ data }) => text(`${data.filename} · ${data.mediaType}`),
}

function describe<K extends keyof Data>(part: Block<K>): TextPart {
  return blockAlternatives[part.type](part)
}

export function blockAlternative(part: CatalogBlock): TextPart | undefined {
  if (part.type === "text" || part.type === "data-hidden" || part.type === "data-surface") return
  return describe(part)
}

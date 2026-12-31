/** Keep untrusted content out of terminal control sequences and the surrounding chrome. */
export function safeText(value: string): string {
  return value.replace(/\r\n/g, "\n").replaceAll("\t", "  ")
    .replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, char => char === "\n" ? char : "�")
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const width = Bun.stringWidth

/** Hard breaks survive. Prefer spaces, then break long words at a whole grapheme. */
export function* wrap(value: string, columns: number): Generator<string> {
  const limit = Math.max(2, columns)
  for (const line of safeText(value).split("\n")) {
    if (width(line) <= limit) {
      yield line
      continue
    }
    let row = ""
    let used = 0
    let space = -1
    for (const { segment } of graphemes.segment(line)) {
      const size = width(segment)
      if (used + size > limit) {
        const cut = space >= limit / 2 ? space + 1 : row.length
        yield row.slice(0, cut)
        row = row.slice(cut)
        space = -1
        used = width(row)
      }
      if (segment === " ") space = row.length
      row += segment
      used += size
    }
    if (row) yield row
  }
}

/** Only chrome may be clipped. Content always wraps. */
export function fit(value: string, columns: number): string {
  if (columns < 1) return ""
  let label = safeText(value).replaceAll("\n", " ")
  if (width(label) > columns) {
    let used = 0
    let end = 0
    for (const { segment } of graphemes.segment(label)) {
      used += width(segment)
      if (used >= columns) break
      end += segment.length
    }
    label = label.slice(0, end) + "…"
  }
  return label + " ".repeat(Math.max(0, columns - width(label)))
}

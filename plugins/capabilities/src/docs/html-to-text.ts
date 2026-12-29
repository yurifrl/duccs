/** A place in a page an address can name, and where its words start. */
export interface PageSection {
  /** The element's `id`: what follows `#` in an address. */
  id: string
  /** The index in the page's text where the section begins. */
  at: number
}

/** A page as `docs_fetch` keeps it: the heading it gave itself, and its readable words. */
export interface PageText {
  /** The page's `<title>`, when it has one. */
  title?: string
  /** The page's words, tags gone and whitespace collapsed to single spaces. */
  text: string
  /** The headings and definitions that have an address of their own, when the page has any. */
  sections?: PageSection[]
}

/**
 * The entities a documentation page actually uses. An unknown one is left as written rather than
 * dropped: a stray `&crarr;` in the text is honest, a silent hole is not.
 */
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  middot: "\u00b7",
  times: "\u00d7",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  rsquo: "\u2019",
  lsquo: "\u2018",
  ldquo: "\u201c",
  rdquo: "\u201d",
  laquo: "\u00ab",
  raquo: "\u00bb",
  deg: "\u00b0",
}

/**
 * What the browser treats as code rather than words (§6: a page's text is kept, and the frame is
 * what draws a page). A `<script>` may hold `<` and `>` that would otherwise look like tags, so
 * these elements go in one piece, before tags are stripped. The `$` branch covers a page cut off
 * mid-element.
 */
const SILENT = /<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi

/** One tag, opening or closing; what is left after this is the page's words. */
const TAG = /<[^>]*>/g

/** A `<title>` and its text, as the page wrote it. */
const TITLE = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i

/** The opening of a heading or definition an address can name, up to the value of its `id`. */
const NAMED = "<(?:h[1-6]|section|dt)\\b[^>]*?\\sid\\s*=\\s*[\"']"

/** Just before each of those, so a page splits into its sections. */
const SECTION_START = new RegExp(`(?=${NAMED})`, "i")

/** The `id` of the section a piece of a split page opens with. */
const SECTION_ID = new RegExp(`^${NAMED}([^"']+)["']`, "i")

/** A character reference: named, decimal, or hexadecimal. */
const REFERENCE = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi

/**
 * The page's words: tags to spaces, references to characters, runs of whitespace to one. A
 * reference it cannot resolve stays exactly as written, so nothing silently disappears.
 */
function textOf(html: string): string {
  return html
    .replace(TAG, " ")
    .replace(REFERENCE, (whole: string, body: string) => {
      if (!body.startsWith("#")) return ENTITIES[body.toLowerCase()] ?? whole
      const hexadecimal = body[1]?.toLowerCase() === "x"
      const point = Number.parseInt(body.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10)
      // A lone surrogate is not a character, and `fromCodePoint` would throw on one.
      if (!Number.isInteger(point) || point < 1 || point > 0x10ffff) return whole
      if (point >= 0xd800 && point <= 0xdfff) return whole
      return String.fromCodePoint(point)
    })
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * A page's text, for the model to read and quote (§6). A regex converter is enough for
 * documentation: the text is what the duck cites, and drawing the page is the frame's job, not
 * this one's. The title is taken out of the body so the text does not open by repeating the
 * heading `docs_fetch` already prints beside the address.
 */
export function htmlToText(html: string): PageText {
  const quiet = html.replace(/<!--[\s\S]*?-->/g, " ").replace(SILENT, " ")
  const title = textOf(TITLE.exec(quiet)?.[1] ?? "")

  let text = ""
  const sections: PageSection[] = []
  /** A section with no words of its own, such as a wrapper, begins where the next words do. */
  let opened: string[] = []
  for (const piece of quiet.replace(TITLE, " ").split(SECTION_START)) {
    const id = SECTION_ID.exec(piece)?.[1]
    if (id !== undefined) opened.push(id)
    const words = textOf(piece)
    if (words === "") continue
    if (text !== "") text += " "
    sections.push(...opened.map((name) => ({ id: name, at: text.length })))
    opened = []
    text += words
  }

  return {
    ...(title === "" ? {} : { title }),
    text,
    ...(sections.length === 0 ? {} : { sections }),
  }
}

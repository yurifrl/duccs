import type { MessagePart, Surface, ToolPart } from "@duck/contracts"

/** The entry file of a published page (§6): every page has one at its root. */
export const PAGE_ENTRY = "index.html"

/** How many characters of a title a file name keeps, so a long one stays a file (§10). */
const SLUG_LIMIT = 60

/**
 * The YAML block a note opens with (§10). Every value is written double-quoted
 * and JSON-escaped, so a title with a colon, a quote or a newline still reads
 * back as the one string it was.
 */
export function frontMatter(fields: readonly (readonly [string, string])[]): string {
  const lines = fields.map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
  return `---\n${lines.join("\n")}\n---\n\n`
}

/** A title as a file name: lowercase, dashes between words, never empty (§10). */
export function slug(title: string): string {
  const slugged = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_LIMIT)
    .replace(/-+$/g, "")
  return slugged === "" ? "note" : slugged
}

/** A message's parts as the markdown a note holds: text, blocks as fences and links (§10). */
export function renderParts(parts: readonly MessagePart[]): string {
  return parts
    .map(renderPart)
    .map((text) => text.trim())
    .filter((text) => text !== "")
    .join("\n\n")
}

/**
 * A surface version as a note (§10): markdown as it stands, an html page as the
 * copy beside the note, and a canvas's source as the fence a reader can open.
 * `page` is the copy's path relative to the note, as `copyPage` returns it.
 */
export function renderSurface(surface: Surface, text: string, page?: string): string {
  switch (surface.renderer) {
    case "markdown":
      return text.trim()
    case "html":
      return page === undefined ? fence("html", text) : `[the page](${page})`
    case "json-render":
    case "openui":
      return fence("json", text)
  }
}

/**
 * One tool call as the room shows it: its name, its state, and the output it has
 * when it has one. The output is a fence, because it is text of no known language.
 */
function renderTool(part: ToolPart): string {
  const name = part.type.slice("tool-".length)
  const line = `**${name}** — ${part.state}`
  return part.output === undefined || part.output.trim() === ""
    ? line
    : `${line}\n\n${fence("text", part.output)}`
}

/** True for a tool part, whose `type` is the free `tool-<name>` form (§6). */
function isToolPart(part: MessagePart): part is ToolPart {
  return "state" in part
}

function renderPart(part: MessagePart): string {
  if (isToolPart(part)) return renderTool(part)
  switch (part.type) {
    case "text":
      return part.text
    case "data-summary": {
      const bullets = part.data.items.map((item) => `- ${item}`)
      return [`### ${part.data.title}`, ...bullets].join("\n")
    }
    case "data-table":
      return renderTable(part.data.columns, part.data.rows)
    case "data-stats":
      return part.data.items.map((item) => `- **${item.label}**: ${item.value}`).join("\n")
    case "data-grid":
      return part.data.items.map((item) => `#### ${item.title}\n\n${item.detail}`).join("\n\n")
    case "data-code": {
      const head = part.data.file === undefined ? "" : `\`${part.data.file}\`\n\n`
      const code = fence(part.data.lang ?? "", part.data.lines.join("\n"))
      const notes = (part.data.notes ?? []).map((note) => `- line ${note.line}: ${note.text}`)
      return [head + code, ...notes].join("\n\n")
    }
    case "data-edit": {
      const head = [`**${part.data.file}** — ${part.data.stat}`]
      if (part.data.title !== undefined) head.push(part.data.title)
      if (part.data.blurb !== undefined) head.push(part.data.blurb)
      const diff = fence("diff", part.data.hunks.map((hunk) => hunk.text).join("\n"))
      return [...head, diff].join("\n\n")
    }
    case "data-warning": {
      const quoted = part.data.text
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")
      const head = `> [!${part.data.level.toUpperCase()}]`
      return part.data.title === undefined
        ? `${head}\n${quoted}`
        : `${head}\n> **${part.data.title}**\n${quoted}`
    }
    case "data-image": {
      const data = part.data
      if (data.kind === "url") {
        const image = `![${data.alt ?? ""}](${data.url})`
        return data.caption === undefined ? image : `${image}\n\n*${data.caption}*`
      }
      const svg = fence("svg", data.svg)
      return data.caption === undefined ? svg : `${svg}\n\n*${data.caption}*`
    }
    case "data-diagram":
      return fence("svg", part.data.svg)
    case "data-mermaid":
      return fence("mermaid", part.data.source)
    case "data-slides": {
      const data = part.data
      return [
        `### ${data.title}`,
        `_${data.deck} — slide ${data.slide} of ${data.total}_`,
        data.kicker,
        `_${data.foot}_`,
      ].join("\n\n")
    }
    case "data-deck": {
      const chips = part.data.chips.map((chip) => `- ${chip}`)
      return [`### ${part.data.title}`, part.data.progress, part.data.question, ...chips].join(
        "\n\n",
      )
    }
    case "data-video":
      return [
        `[${part.data.title}](${part.data.url})`,
        `_${part.data.provider} · ${part.data.duration}s_`,
      ].join("\n\n")
    case "data-source": {
      const head = part.data.head ?? part.data.domain
      const quoted = part.data.quote
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n")
      const code =
        part.data.code === undefined ? "" : `\n\n${fence("", part.data.code.join("\n"))}`
      const foot = part.data.foot === undefined ? "" : `\n\n_${part.data.foot}_`
      return [`[${head}](${part.data.url})`, quoted].join("\n\n") + code + foot
    }
    case "data-surface":
      return `surface \`${part.data.surfaceId}\` version ${part.data.version}`
    case "file":
      return `[${part.data.filename}](${part.data.url})`
    case "data-hidden":
      return renderParts(part.data.wraps)
  }
}

/** A GFM table: a header row, the divider that makes it one, and a row per line (§10). */
function renderTable(columns: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]): string =>
    `| ${cells.map(cell).join(" | ")} |`
  const divider = `| ${columns.map(() => "---").join(" | ")} |`
  return [line(columns), divider, ...rows.map(line)].join("\n")
}

/** A cell that keeps its text on one line and does not end the table (§10). */
function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, "<br>")
}

/**
 * A fenced block. The fence is longer than any run of backticks in the text, so
 * a code block that itself holds a fence is still written as it stands.
 */
function fence(lang: string, text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length))
  const ticks = "`".repeat(Math.max(3, longest + 1))
  return `${ticks}${lang}\n${text}\n${ticks}`
}

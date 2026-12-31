import { MAX_PAGE_FILE_BYTES, PAGE_ENTRY, type Renderer } from "@duck/contracts"
import { z } from "zod"

/**
 * The `html` renderer's core half (§6): its source is a published page — every
 * file of the folder, keyed by a path inside it, the entry file first. A surface
 * that shows an outside site carries no source at all: its frame is the address
 * it shows, so nothing here validates or patches one.
 */

/** A published page: every file of its folder, keyed by a path inside it (§6). */
export const HtmlPageSchema = z.record(z.string(), z.string())
export type HtmlPage = z.infer<typeof HtmlPageSchema>

/** The prompt text a duck reads before it writes a page. */
const PROMPT = [
  "HTML: you publish a page as a folder of your own files.",
  "",
  "A page is `index.html` at the folder's root plus the files it names by a relative path — all",
  "of them inside the folder, none fetched from a network. Put the CSS in a `<style>` block and",
  "the script in a `<script>` block, so the page stands alone. It runs in a frame with scripts",
  "allowed, on an origin of its own — a host of its own on the core's pages port — so its storage",
  "and cookies are its own and no other page's. It may fetch its own files and the origins its",
  "`page.json` names, and nothing more.",
  "",
  'Mark the parts a person may comment on with `data-duck-id` — `data-duck-id="walk-hero"` —',
  "one stable id per element. Those are the only ids a comment or an action can name.",
  "",
  "The mount hands the page `surface`, `version` and `nonce` as query parameters. Send an action",
  "or a comment to the app through the bridge:",
  "",
  '  const p = new URLSearchParams(location.search)',
  "  const post = (message) => window.parent.postMessage(",
  '    { channel: "duck-surface", nonce: p.get("nonce"), ...message }, "*")',
  '  post({ kind: "action", action: { surfaceId: p.get("surface"), version: Number(p.get("version")),',
  '    elementId: "walk-hero", name: "next", params: {} } })',
  '  post({ kind: "comment", comment: { surfaceId: p.get("surface"), version: Number(p.get("version")),',
  '    elementId: "walk-hero", text: "why this step?" } })',
].join("\n")

/** One readable line per problem; empty when the folder is a page we can serve (§6). */
export function validateHtml(source: unknown): string[] {
  const parsed = HtmlPageSchema.safeParse(source)
  if (!parsed.success) {
    return ["An HTML page is a folder of files: this source is not one."]
  }

  const files = parsed.data
  const names = Object.keys(files).sort()
  if (names.length === 0) {
    return [`The published folder is empty: it needs a ${PAGE_ENTRY} at its root.`]
  }

  const problems: string[] = []
  for (const name of names) {
    const parts = name.split("/")
    const inside =
      name.length > 0 &&
      !name.startsWith("/") &&
      !name.includes("\\") &&
      parts.every((part) => part !== "" && part !== "." && part !== "..")
    if (!inside) {
      problems.push(`"${name}" is not a path inside the folder; a page may not reach out of it.`)
      continue
    }
    const size = new TextEncoder().encode(files[name] ?? "").length
    if (size > MAX_PAGE_FILE_BYTES) {
      problems.push(
        `"${name}" is ${Math.ceil(size / 1024)} KB; a page file may be at most ${MAX_PAGE_FILE_BYTES / 1024} KB.`,
      )
    }
  }

  const entry = files[PAGE_ENTRY]
  if (entry === undefined) {
    problems.push(
      `The folder has no ${PAGE_ENTRY} at its root: it holds ${names.slice(0, 5).join(", ")}.`,
    )
  } else if (entry.trim().length === 0) {
    problems.push(`${PAGE_ENTRY} is empty; it is the page itself.`)
  }
  return problems
}

const DUCK_ID = /\bdata-duck-id\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/**
 * Every `data-duck-id` in the entry file, read from the text: the core process
 * has no browser, so a parser is the whole job (§6).
 */
export function htmlElementIds(source: unknown): string[] {
  const parsed = HtmlPageSchema.safeParse(source)
  if (!parsed.success) return []
  const html = parsed.data[PAGE_ENTRY] ?? ""
  const ids = new Set<string>()
  for (const match of html.matchAll(DUCK_ID)) {
    const id = (match[1] ?? match[2] ?? "").trim()
    if (id.length > 0) ids.add(id)
  }
  return [...ids].sort()
}

export const htmlRenderer: Renderer = {
  id: "render-html",
  renderer: "html",
  components: [],
  source: HtmlPageSchema,
  patchInput: HtmlPageSchema,
  prompt: () => PROMPT,
  validate: validateHtml,
  // Nothing diffs pages: a patch is the next folder, written whole (§6). A folder
  // that is not a page is refused in one line rather than thrown, so a duck reads
  // the reason and writes it again.
  patch: (_source: unknown, patch: unknown) => {
    const errors = validateHtml(patch)
    if (errors.length > 0) return { errors }
    return { source: HtmlPageSchema.parse(patch), errors: [] }
  },
  elementIds: htmlElementIds,
}

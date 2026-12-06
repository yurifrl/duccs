import { CATALOG_COMPONENT_NAMES, type CatalogComponentName, catalogPartType } from "@duck/contracts"

/**
 * The type string per catalog component, as `post_block` accepts it: the part type the
 * contracts declare for that component, so the prompt cannot name a type the catalog does not
 * have (§6). A test feeds every entry to `parseBlock`.
 */
const BLOCK_TYPES: Record<CatalogComponentName, string> = Object.fromEntries(
  CATALOG_COMPONENT_NAMES.map((name) => [name, catalogPartType(name)]),
) as Record<CatalogComponentName, string>

/**
 * One line per catalog component: what it is for and the props it takes. Keyed by
 * `CatalogComponentName`, so adding a component to the contracts without describing it here
 * is a compile error, and the prompt below cannot drift from the catalog.
 */
const COMPONENTS: Record<CatalogComponentName, string> = {
  text: "prose, carried flat rather than under `data`",
  summary: "a title and the few points that matter — `title`, `items`",
  table: "rows against named columns — `columns`, `rows`",
  stats: "numbers worth reading at a glance — `items` of `label`, `value`",
  grid: "cards in a two- or four-up layout — `layout`, `items` of `title`, `detail`",
  code: "a file or an excerpt with optional line notes — `file`, `lang`, `lines`, `notes`",
  diff: "a change with its hunks and stat — `file`, `stat`, `title`, `hunks`",
  warning: "a caution the reader must not miss — `level` of info, warn or danger, `text`",
  image: "a picture, inline SVG or by URL — `kind`, then `svg` or `url`, plus `alt`",
  diagram: "a flow or tree of labelled nodes and edges — `kind`, `nodes`, `edges`, `svg`",
  mermaid: "a Mermaid source the client draws — `source`",
  slides: "one slide of a deck — `deck`, `slide`, `total`, `title`, `kicker`, `foot`",
  deck: "a question with chips to answer it — `title`, `progress`, `question`, `chips`",
  video: "a clip with its poster and duration — `provider`, `title`, `poster`, `duration`, `url`",
  source: "a quote with the page it came from — `domain`, `url`, `quote`, `head`, `foot`",
  surface: "a canvas version to point at — `surfaceId`, `version`",
  file: "an attachment the reader can open — `filename`, `mediaType`, `url`",
  hidden: "a strip that holds earlier parts folded away — `title`, `wraps`",
}

/** The one line the prompt gives a component: the type to send, then what it shows. */
function line(name: CatalogComponentName): string {
  return `- ${BLOCK_TYPES[name]} — ${COMPONENTS[name]}`
}

/** The `blocks` prompt section: every catalog block, named, with the shape to send it in. */
export const BLOCKS_PROMPT = [
  "A message part is text, a tool card, or one catalog block. Text alone is not a complete answer:",
  "every answer carries at least one block, sent with the `post_block` tool.",
  "",
  'A block is `{ "type": "data-<name>", "data": { … } }`, or `{ "type": "text", "text": "…" }` for prose.',
  "The blocks you may send:",
  ...CATALOG_COMPONENT_NAMES.map(line),
  "",
  "Pick the block that shows the thing rather than describing it: a diff for a change, a diagram for",
  "a flow, a table for rows, a warning for a risk. Prose is a block too: send it as `text`.",
].join("\n")

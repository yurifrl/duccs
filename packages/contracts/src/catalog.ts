import { z } from "zod"
import { TextPartSchema, ToolPartSchema } from "./part"
import type { SurfaceRenderer, SurfaceSite } from "./surface"

/**
 * The catalog of §6: one Zod definition per drawable type, producing the
 * json-render catalog and the OpenUI library. The leaves and their containers
 * both live here, so a renderer and a duck's prompt read one list; the leaves
 * are defined first because message parts come from them alone.
 */

export const TextPropsSchema = z.object({ text: z.string() })

export const SummaryPropsSchema = z.object({
  title: z.string(),
  items: z.array(z.string()),
})

export const TablePropsSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
})

export const StatsPropsSchema = z.object({
  items: z.array(z.object({ label: z.string(), value: z.string() })),
})

export const GridPropsSchema = z.object({
  layout: z.enum(["2up", "4up"]),
  items: z.array(z.object({ title: z.string(), detail: z.string() })),
})

export const CodeNoteSchema = z.object({
  line: z.number().int().positive(),
  text: z.string(),
})

export const CodePropsSchema = z.object({
  lang: z.string().optional(),
  file: z.string().optional(),
  lines: z.array(z.string()),
  notes: z.array(CodeNoteSchema).optional(),
})

export const DiffHunkSchema = z.object({
  kind: z.enum(["hunk", "ctx", "add", "del"]),
  text: z.string(),
})

export const DiffPropsSchema = z.object({
  file: z.string(),
  stat: z.string(),
  title: z.string().optional(),
  blurb: z.string().optional(),
  hunks: z.array(DiffHunkSchema),
})

export const WarningPropsSchema = z.object({
  level: z.enum(["info", "warn", "danger"]),
  title: z.string().optional(),
  text: z.string(),
})

export const ImagePropsSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("inline-svg"),
    svg: z.string(),
    alt: z.string().optional(),
    caption: z.string().optional(),
  }),
  z.object({
    kind: z.literal("url"),
    url: z.string(),
    alt: z.string().optional(),
    caption: z.string().optional(),
  }),
])
export type ImageProps = z.infer<typeof ImagePropsSchema>

export const DiagramNodeSchema = z.object({ id: z.string(), label: z.string() })
export const DiagramEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
})

export const DiagramPropsSchema = z.object({
  kind: z.enum(["flow", "tree"]),
  nodes: z.array(DiagramNodeSchema),
  edges: z.array(DiagramEdgeSchema),
  svg: z.string(),
})

export const MermaidPropsSchema = z.object({ source: z.string() })

export const SlidesPropsSchema = z.object({
  deck: z.string(),
  slide: z.number().int().positive(),
  total: z.number().int().positive(),
  title: z.string(),
  kicker: z.string(),
  foot: z.string(),
})

export const DeckPropsSchema = z.object({
  title: z.string(),
  progress: z.string(),
  question: z.string(),
  chips: z.array(z.string()),
})

export const VideoPropsSchema = z.object({
  provider: z.string(),
  title: z.string(),
  /** Poster image URL. */
  poster: z.string(),
  /** Duration in seconds. */
  duration: z.number().nonnegative(),
  url: z.string(),
})

/** Video durations are in seconds. Both poster and text views show whole seconds. */
export function videoClock(duration: number): string {
  const minutes = Math.floor(duration / 60)
  const seconds = Math.floor(duration % 60)
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}

export const SourcePropsSchema = z.object({
  domain: z.string(),
  path: z.string().optional(),
  url: z.string(),
  head: z.string().optional(),
  quote: z.string(),
  code: z.array(z.string()).optional(),
  foot: z.string().optional(),
})

export const SurfaceRefPropsSchema = z.object({
  surfaceId: z.string(),
  version: z.number().int().nonnegative(),
})

export const FilePropsSchema = z.object({
  filename: z.string(),
  mediaType: z.string(),
  url: z.string(),
})

/** The parts a hidden strip wraps; the recursion back into `MessagePart` ends here (§6). */
export interface HiddenProps {
  title: string
  promise?: string
  wraps: MessagePart[]
}

export const HiddenPropsSchema: z.ZodType<HiddenProps> = z.object({
  title: z.string(),
  promise: z.string().optional(),
  wraps: z.array(z.lazy(() => MessagePartSchema)),
})

export const SummaryBlockSchema = z.object({
  type: z.literal("data-summary"),
  data: SummaryPropsSchema,
})
export const TableBlockSchema = z.object({ type: z.literal("data-table"), data: TablePropsSchema })
export const StatsBlockSchema = z.object({ type: z.literal("data-stats"), data: StatsPropsSchema })
export const GridBlockSchema = z.object({ type: z.literal("data-grid"), data: GridPropsSchema })
export const CodeBlockSchema = z.object({ type: z.literal("data-code"), data: CodePropsSchema })
export const DiffBlockSchema = z.object({ type: z.literal("data-edit"), data: DiffPropsSchema })
export const WarningBlockSchema = z.object({
  type: z.literal("data-warning"),
  data: WarningPropsSchema,
})
export const ImageBlockSchema = z.object({ type: z.literal("data-image"), data: ImagePropsSchema })
export const DiagramBlockSchema = z.object({
  type: z.literal("data-diagram"),
  data: DiagramPropsSchema,
})
export const MermaidBlockSchema = z.object({
  type: z.literal("data-mermaid"),
  data: MermaidPropsSchema,
})
export const SlidesBlockSchema = z.object({
  type: z.literal("data-slides"),
  data: SlidesPropsSchema,
})
export const DeckBlockSchema = z.object({ type: z.literal("data-deck"), data: DeckPropsSchema })
export const VideoBlockSchema = z.object({ type: z.literal("data-video"), data: VideoPropsSchema })
export const SourceBlockSchema = z.object({
  type: z.literal("data-source"),
  data: SourcePropsSchema,
})
export const SurfaceRefBlockSchema = z.object({
  type: z.literal("data-surface"),
  data: SurfaceRefPropsSchema,
})
export const FileBlockSchema = z.object({ type: z.literal("file"), data: FilePropsSchema })
export const HiddenBlockSchema = z.object({
  type: z.literal("data-hidden"),
  data: HiddenPropsSchema,
})

/**
 * The layout containers (§6): a canvas composes freely, so a container holds the
 * ids of the elements it draws, in order, and says how it arranges them. An id
 * names an element the body declares once, and the same element appears in one
 * container only, so the drawn tree stays a tree.
 */
const ChildrenSchema = z.array(z.string().min(1))

/** A titled section: the frame a canvas is composed inside, and the one that may nest. */
export const SectionPropsSchema = z.object({ title: z.string(), children: ChildrenSchema })

/** A band across the canvas, toned to say whether it is context, accent or a caution. */
export const BandPropsSchema = z.object({
  tone: z.enum(["quiet", "accent", "danger"]).optional(),
  children: ChildrenSchema,
})

/** A vertical run of elements. */
export const StackPropsSchema = z.object({
  gap: z.enum(["tight", "normal", "loose"]).optional(),
  children: ChildrenSchema,
})

/** A horizontal run of elements. */
export const RowPropsSchema = z.object({
  align: z.enum(["start", "center", "end"]).optional(),
  children: ChildrenSchema,
})

/** Side-by-side columns, each child's share of the width, equal when `weights` is absent. */
export const ColumnsPropsSchema = z.object({
  weights: z.array(z.number().positive()).optional(),
  children: ChildrenSchema,
})

/** One card: an optional heading and detail over the elements it holds. */
export const CardPropsSchema = z.object({
  title: z.string().optional(),
  detail: z.string().optional(),
  children: ChildrenSchema,
})

/** The component names the catalog declares, in the order §6 lists them. */
export const CATALOG_COMPONENT_NAMES = [
  "text",
  "summary",
  "table",
  "stats",
  "grid",
  "code",
  "diff",
  "warning",
  "image",
  "diagram",
  "mermaid",
  "slides",
  "deck",
  "video",
  "source",
  "surface",
  "file",
  "hidden",
] as const

export type CatalogComponentName = (typeof CATALOG_COMPONENT_NAMES)[number]

/**
 * The containers a canvas body may name beside the catalog's leaves (§6). A
 * layout never leaves as a message part: it exists so a duck composes a canvas,
 * and only a canvas draws it.
 */
export const CATALOG_LAYOUT_NAMES = ["section", "band", "stack", "row", "columns", "card"] as const
export type CatalogLayoutName = (typeof CATALOG_LAYOUT_NAMES)[number]

/** Every type an element of a canvas body may take: the leaves, then the containers (§6). */
export const CATALOG_DRAWABLE_NAMES = [...CATALOG_COMPONENT_NAMES, ...CATALOG_LAYOUT_NAMES] as const
export type CatalogDrawableName = (typeof CATALOG_DRAWABLE_NAMES)[number]

/** Whether a canvas body names this type as a container rather than a leaf (§6). */
export function isCatalogLayout(name: string): name is CatalogLayoutName {
  return (CATALOG_LAYOUT_NAMES as readonly string[]).includes(name)
}

/**
 * The `type` one catalog component leaves as in a room (§6): `text` is the text
 * part, `diff` the edit card, `file` the file strip, and the rest `data-<name>`.
 * A tool that posts a block reads the part type here instead of switching on names.
 */
export const CATALOG_PART_TYPES: Record<CatalogComponentName, string> = {
  text: "text",
  summary: "data-summary",
  table: "data-table",
  stats: "data-stats",
  grid: "data-grid",
  code: "data-code",
  diff: "data-edit",
  warning: "data-warning",
  image: "data-image",
  diagram: "data-diagram",
  mermaid: "data-mermaid",
  slides: "data-slides",
  deck: "data-deck",
  video: "data-video",
  source: "data-source",
  surface: "data-surface",
  file: "file",
  hidden: "data-hidden",
}

/** The part type one catalog component leaves as (§6). */
export function catalogPartType(name: CatalogComponentName): string {
  return CATALOG_PART_TYPES[name]
}

/**
 * What each drawable type means, in one line, so a duck's prompt describes the
 * same catalog a renderer draws (§6). A renderer reads these instead of keeping
 * a second copy that drifts.
 */
export const CATALOG_COMPONENT_DESCRIPTIONS: Record<CatalogDrawableName, string> = {
  text: "a paragraph of prose",
  summary: "a titled list of points",
  table: "a table: named columns and rows of cells",
  stats: "figures with labels and their change",
  grid: "cards in a two- or four-up layout",
  code: "source lines, with a language, a file and notes on a line",
  diff: "an edit: a file, its hunks and what changed",
  warning: "a caution the reader must see",
  image: "an image by URL or data, with a caption and alt text",
  diagram: "a diagram the client draws from nodes and edges",
  mermaid: "a Mermaid source the client draws",
  slides: "a deck of slides, each a title and its points",
  deck: "a deck read straight from a file",
  video: "a video by URL, with a poster",
  source: "a citation: what was read and where",
  surface: "a reference to a surface version",
  file: "a file strip: a path, its state and an optional excerpt",
  hidden: "a strip that hides parts behind a title until the reader opens it",
  section: "a titled section: the frame a canvas is composed inside",
  band: "a band across the canvas, toned as context, accent or caution",
  stack: "a vertical run of elements",
  row: "a horizontal run of elements",
  columns: "elements side by side, each with a share of the width",
  card: "one card: a heading, a detail and the elements it holds",
}

export const CATALOG_LAYOUT_SCHEMAS = {
  section: SectionPropsSchema,
  band: BandPropsSchema,
  stack: StackPropsSchema,
  row: RowPropsSchema,
  columns: ColumnsPropsSchema,
  card: CardPropsSchema,
} satisfies Record<CatalogLayoutName, z.ZodTypeAny>

/** The props schema per drawable type; a renderer is handed these to build its catalog. */
export const CATALOG_PROPS_SCHEMAS: Record<CatalogDrawableName, z.ZodTypeAny> = {
  text: TextPropsSchema,
  summary: SummaryPropsSchema,
  table: TablePropsSchema,
  stats: StatsPropsSchema,
  grid: GridPropsSchema,
  code: CodePropsSchema,
  diff: DiffPropsSchema,
  warning: WarningPropsSchema,
  image: ImagePropsSchema,
  diagram: DiagramPropsSchema,
  mermaid: MermaidPropsSchema,
  slides: SlidesPropsSchema,
  deck: DeckPropsSchema,
  video: VideoPropsSchema,
  source: SourcePropsSchema,
  surface: SurfaceRefPropsSchema,
  file: FilePropsSchema,
  hidden: HiddenPropsSchema,
  ...CATALOG_LAYOUT_SCHEMAS,
}

/** Every block a duck may send as one message part (§6), the text component included. */
export const CatalogBlockSchema = z.discriminatedUnion("type", [
  TextPartSchema,
  SummaryBlockSchema,
  TableBlockSchema,
  StatsBlockSchema,
  GridBlockSchema,
  CodeBlockSchema,
  DiffBlockSchema,
  WarningBlockSchema,
  ImageBlockSchema,
  DiagramBlockSchema,
  MermaidBlockSchema,
  SlidesBlockSchema,
  DeckBlockSchema,
  VideoBlockSchema,
  SourceBlockSchema,
  SurfaceRefBlockSchema,
  FileBlockSchema,
  HiddenBlockSchema,
])
export type CatalogBlock = z.infer<typeof CatalogBlockSchema>

/** Decode a canvas leaf using the same wire schema as an inline block. */
export function catalogPart(name: CatalogComponentName, props: unknown): CatalogBlock {
  const type = catalogPartType(name)
  if (type === "text") return { type, ...TextPropsSchema.parse(props) }
  return CatalogBlockSchema.parse({ type, data: props })
}

/** Only the client decides when to descend into a layout. Children retain source order. */
export interface SurfaceVisitor {
  leaf(id: string, part: CatalogBlock): void
  layout(
    id: string,
    name: CatalogLayoutName,
    props: z.infer<typeof CardPropsSchema> & Pick<z.infer<typeof BandPropsSchema>, "tone">,
    visitChildren: () => void,
  ): void
  unavailable(id: string): void
}

/** A renderer-owned, read-only projection. No tools, host services or UI objects cross it. */
export interface SurfaceAlternative {
  renderer: SurfaceRenderer
  visit(source: unknown, visitor: SurfaceVisitor, frame?: SurfaceSite): void
}

/**
 * One part of a message (§6): text, a `tool-<name>` part, or a catalog block.
 * A block carries the component's props under `data`. The union lives here
 * rather than beside the message because its blocks recurse back into it.
 */
export const MessagePartSchema = z.union([TextPartSchema, ToolPartSchema, CatalogBlockSchema])
export type MessagePart = z.infer<typeof MessagePartSchema>

export type FileBlock = z.infer<typeof FileBlockSchema>
export type SurfaceRefBlock = z.infer<typeof SurfaceRefBlockSchema>

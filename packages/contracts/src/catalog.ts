import { z } from "zod"
import { TextPartSchema, ToolPartSchema } from "./part"

/**
 * The catalog of §6: one Zod definition per component, producing the
 * json-render catalog and the OpenUI library. Leaves are defined before
 * containers because OpenUI props are positional in Zod key order.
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

/** The props schema per component; a renderer is handed these to build its catalog. */
export const CATALOG_PROPS_SCHEMAS: Record<CatalogComponentName, z.ZodTypeAny> = {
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

/**
 * One part of a message (§6): text, a `tool-<name>` part, or a catalog block.
 * A block carries the component's props under `data`. The union lives here
 * rather than beside the message because its blocks recurse back into it.
 */
export const MessagePartSchema = z.union([TextPartSchema, ToolPartSchema, CatalogBlockSchema])
export type MessagePart = z.infer<typeof MessagePartSchema>

export type FileBlock = z.infer<typeof FileBlockSchema>
export type SurfaceRefBlock = z.infer<typeof SurfaceRefBlockSchema>

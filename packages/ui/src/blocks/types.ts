import type { z } from "zod"

import type { CatalogBlock, MessagePart } from "@duck/contracts"
import type {
  BandPropsSchema,
  CardPropsSchema,
  ColumnsPropsSchema,
  RowPropsSchema,
  SectionPropsSchema,
  StackPropsSchema,
} from "@duck/contracts"

/**
 * A view half's props are the core half's schema output (§6): the block
 * payload, as the contracts already describe it. Derived from the part union,
 * never retyped.
 */
export type TextProps = Omit<Extract<MessagePart, { type: "text" }>, "type">
export type SummaryProps = Extract<CatalogBlock, { type: "data-summary" }>["data"]
export type TableProps = Extract<CatalogBlock, { type: "data-table" }>["data"]
export type StatsProps = Extract<CatalogBlock, { type: "data-stats" }>["data"]
export type CodeProps = Extract<CatalogBlock, { type: "data-code" }>["data"]
export type DiffProps = Extract<CatalogBlock, { type: "data-edit" }>["data"]
export type WarningProps = Extract<CatalogBlock, { type: "data-warning" }>["data"]
export type GridProps = Extract<CatalogBlock, { type: "data-grid" }>["data"]
export type ImageProps = Extract<CatalogBlock, { type: "data-image" }>["data"]
export type DiagramProps = Extract<CatalogBlock, { type: "data-diagram" }>["data"]
export type MermaidProps = Extract<CatalogBlock, { type: "data-mermaid" }>["data"]
export type SlidesProps = Extract<CatalogBlock, { type: "data-slides" }>["data"]
export type DeckProps = Extract<CatalogBlock, { type: "data-deck" }>["data"]
export type VideoProps = Extract<CatalogBlock, { type: "data-video" }>["data"]
export type SourceProps = Extract<CatalogBlock, { type: "data-source" }>["data"]
export type SurfaceRefProps = Extract<CatalogBlock, { type: "data-surface" }>["data"]
export type FileProps = Extract<CatalogBlock, { type: "file" }>["data"]
export type HiddenProps = Extract<CatalogBlock, { type: "data-hidden" }>["data"]

/**
 * The canvas layouts' props (§6). A layout is not a message part: only a canvas
 * body names one, and it holds the ids of the elements it draws.
 */
export type SectionProps = z.infer<typeof SectionPropsSchema>
export type BandProps = z.infer<typeof BandPropsSchema>
export type StackProps = z.infer<typeof StackPropsSchema>
export type RowProps = z.infer<typeof RowPropsSchema>
export type ColumnsProps = z.infer<typeof ColumnsPropsSchema>
export type CardProps = z.infer<typeof CardPropsSchema>

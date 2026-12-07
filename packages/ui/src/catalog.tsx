import type { ReactNode } from "react"

import type { MessagePart } from "@duck/contracts"
import { Text, View } from "tamagui"

import { CodeBlock } from "./blocks/Code"
import { DeckBlock } from "./blocks/Deck"
import { DiagramBlock } from "./blocks/Diagram"
import { DiffBlock } from "./blocks/Diff"
import { FileBlock } from "./blocks/File"
import { GridBlock } from "./blocks/Grid"
import { HiddenBlock } from "./blocks/Hidden"
import { ImageBlock } from "./blocks/Image"
import { MermaidBlock } from "./blocks/Mermaid"
import { SlidesBlock } from "./blocks/Slides"
import { SourceBlock } from "./blocks/Source"
import { StatsBlock } from "./blocks/Stats"
import { SummaryBlock } from "./blocks/Summary"
import { SurfaceRefBlock } from "./blocks/SurfaceRef"
import { TableBlock } from "./blocks/Table"
import { TextBlock } from "./blocks/Text"
import { VideoBlock } from "./blocks/Video"
import { WarningBlock } from "./blocks/Warning"
import { palette } from "./theme"

/** A tool part: the call's name, its state, and a line of output when it has one. */
type ToolPart = Extract<MessagePart, { state: "running" | "done" | "interrupted" }>

const TOOL_STATE_COLOR = {
  running: palette.faint,
  done: palette.slate,
  interrupted: palette.dangerFg,
} as const

function ToolLine({ part }: { part: ToolPart }) {
  return (
    <View flexDirection="row" gap={8} alignItems="baseline" paddingVertical={2}>
      <Text fontFamily="mono" fontSize={10} color={palette.faint}>
        {part.type}
      </Text>
      <Text fontFamily="mono" fontSize={10} color={TOOL_STATE_COLOR[part.state]}>
        {part.state}
      </Text>
      {part.output === undefined ? null : (
        <Text flex={1} fontFamily="mono" fontSize={10.5} color={palette.muted}>
          {part.output}
        </Text>
      )}
    </View>
  )
}

/**
 * A block whose view half is not in this package yet. §6 lets a view half come
 * from an installed plugin, so the honest answer is to name the part, not to
 * draw a stand-in.
 */
function MissingView({ part }: { part: MessagePart }) {
  return (
    <View
      borderWidth={1}
      borderColor={palette.line}
      borderStyle="dashed"
      borderRadius={9}
      paddingHorizontal={12}
      paddingVertical={10}
      marginTop={12}
    >
      <Text fontFamily="mono" fontSize={9.5} color={palette.faint}>
        {part.type} · no view installed
      </Text>
    </View>
  )
}

/**
 * Maps one message part to its component (§6). The props are the contracts'
 * own: a view half never restates a schema the core already validates.
 */
export function PartView({
  part,
  renderSurface,
}: {
  part: MessagePart
  /**
   * A `data-surface` part drawn in place (§6). The app supplies it from the
   * room's own surfaces; without it the part is the chip that names the surface.
   */
  renderSurface?: (surfaceId: string, version?: number) => ReactNode
}) {
  if ("state" in part) return <ToolLine part={part} />

  switch (part.type) {
    case "text":
      return <TextBlock text={part.text} />
    case "data-summary":
      return <SummaryBlock title={part.data.title} items={part.data.items} />
    case "data-table":
      return <TableBlock columns={part.data.columns} rows={part.data.rows} />
    case "data-stats":
      return <StatsBlock items={part.data.items} />
    case "data-code":
      return (
        <CodeBlock
          lang={part.data.lang}
          file={part.data.file}
          lines={part.data.lines}
          notes={part.data.notes}
        />
      )
    case "data-edit":
      return (
        <DiffBlock data={part.data} />
      )
    case "data-warning":
      return <WarningBlock level={part.data.level} title={part.data.title} text={part.data.text} />
    case "data-grid":
      return <GridBlock layout={part.data.layout} items={part.data.items} />
    case "data-image":
      return <ImageBlock {...part.data} />
    case "data-diagram":
      return <DiagramBlock {...part.data} />
    case "data-mermaid":
      return <MermaidBlock source={part.data.source} />
    case "data-slides":
      return <SlidesBlock {...part.data} />
    case "data-deck":
      return <DeckBlock {...part.data} />
    case "data-video":
      return <VideoBlock {...part.data} />
    case "data-source":
      return <SourceBlock {...part.data} />
    case "data-surface":
      return renderSurface === undefined ? (
        <SurfaceRefBlock surfaceId={part.data.surfaceId} version={part.data.version} />
      ) : (
        renderSurface(part.data.surfaceId, part.data.version)
      )
    case "file":
      return <FileBlock {...part.data} />
    case "data-hidden":
      return (
        <HiddenBlock
          {...part.data}
          renderPart={(inner) => <PartView part={inner} renderSurface={renderSurface} />}
        />
      )
    default:
      return <MissingView part={part} />
  }
}

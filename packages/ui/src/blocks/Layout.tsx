import type { CatalogLayoutName } from "@duck/contracts"
import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Kicker } from "./common"
import type {
  BandProps,
  CardProps,
  ColumnsProps,
  RowProps,
  SectionProps,
  StackProps,
} from "./types"

/**
 * The canvas layouts (§6): a container draws the elements its `children` name,
 * in order, and the renderer that owns the body supplies `renderChild`, because
 * only it knows the element map. Every layout takes the same two props, so a
 * canvas renderer routes them with one table and no special cases.
 */
export type LayoutSlot = (id: string) => ReactNode

const GAP = { tight: 6, normal: 12, loose: 20 } as const

const ALIGN = { start: "flex-start", center: "center", end: "flex-end" } as const

const BAND = {
  quiet: { bg: palette.paper2, line: palette.line2 },
  accent: { bg: palette.accentSoft, line: palette.accentLine },
  danger: { bg: palette.warnBg, line: palette.warnLine },
} as const

/** A titled section: the frame a canvas is composed inside, and the one that may nest. */
export function SectionBlock({ title, children, renderChild }: SectionProps & { renderChild: LayoutSlot }) {
  return (
    <View marginBottom={2}>
      <Kicker>{title}</Kicker>
      <View marginTop={9}>
        {children.map((id) => (
          <View key={id}>{renderChild(id)}</View>
        ))}
      </View>
    </View>
  )
}

/** A band across the canvas, toned to say whether it is context, accent or a caution. */
export function BandBlock({ tone = "quiet", children, renderChild }: BandProps & { renderChild: LayoutSlot }) {
  const skin = BAND[tone]
  return (
    <View
      borderWidth={1}
      borderColor={skin.line}
      backgroundColor={skin.bg}
      borderRadius={10}
      paddingHorizontal={12}
      paddingVertical={10}
      gap={8}
    >
      {children.map((id) => (
        <View key={id}>{renderChild(id)}</View>
      ))}
    </View>
  )
}

/** A vertical run of elements. */
export function StackBlock({ gap = "normal", children, renderChild }: StackProps & { renderChild: LayoutSlot }) {
  return (
    <View gap={GAP[gap]}>
      {children.map((id) => (
        <View key={id}>{renderChild(id)}</View>
      ))}
    </View>
  )
}

/** A horizontal run of elements. */
export function RowBlock({ align = "start", children, renderChild }: RowProps & { renderChild: LayoutSlot }) {
  return (
    <View flexDirection="row" gap={12} alignItems={ALIGN[align]}>
      {children.map((id) => (
        <View key={id} flexShrink={1} minWidth={0}>
          {renderChild(id)}
        </View>
      ))}
    </View>
  )
}

/** Side-by-side columns, each child's share of the width, equal when `weights` is absent. */
export function ColumnsBlock({ weights, children, renderChild }: ColumnsProps & { renderChild: LayoutSlot }) {
  return (
    <View flexDirection="row" gap={14} alignItems="flex-start">
      {children.map((id, index) => (
        <View key={id} flexGrow={weights?.[index] ?? 1} flexBasis={0} minWidth={0}>
          {renderChild(id)}
        </View>
      ))}
    </View>
  )
}

/** One card: an optional heading and detail over the elements it holds. */
export function CardBlock({ title, detail, children, renderChild }: CardProps & { renderChild: LayoutSlot }) {
  return (
    <View
      borderWidth={1}
      borderColor={palette.line}
      borderRadius={11}
      backgroundColor={palette.card}
      padding={13}
    >
      {title === undefined ? null : (
        <Text fontFamily="sans" fontSize={13} fontWeight="600" color={palette.ink}>
          {title}
        </Text>
      )}
      {detail === undefined ? null : (
        <Text marginTop={3} fontFamily="sans" fontSize={11.5} lineHeight="17px" color={palette.muted}>
          {detail}
        </Text>
      )}
      {title === undefined && detail === undefined ? null : <View height={9} />}
      <View gap={9}>{children.map((id) => <View key={id}>{renderChild(id)}</View>)}</View>
    </View>
  )
}

/**
 * One layout element, by the name a canvas body gave it (§6). A renderer routes
 * a `{ type, props }` element here when `isCatalogLayout(type)` holds; anything
 * else is a leaf the catalog's own components draw.
 */
export function LayoutView({
  name,
  props,
  renderChild,
}: {
  name: CatalogLayoutName
  props: unknown
  renderChild: LayoutSlot
}) {
  switch (name) {
    case "section":
      return <SectionBlock {...(props as SectionProps)} renderChild={renderChild} />
    case "band":
      return <BandBlock {...(props as BandProps)} renderChild={renderChild} />
    case "stack":
      return <StackBlock {...(props as StackProps)} renderChild={renderChild} />
    case "row":
      return <RowBlock {...(props as RowProps)} renderChild={renderChild} />
    case "columns":
      return <ColumnsBlock {...(props as ColumnsProps)} renderChild={renderChild} />
    case "card":
      return <CardBlock {...(props as CardProps)} renderChild={renderChild} />
  }
}

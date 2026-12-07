import type { Surface, SurfaceComment } from "@duck/contracts"
import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { SurfaceFrame } from "../shell/SurfaceFrame"
import { pressable } from "../shell/pressable"
import { palette } from "../theme"

/**
 * A surface drawn inside the message that names it (§6): the same frame a tab
 * shows, held to a bounded height so the log stays readable, and one way out —
 * the tab that owns it. Annotations belong to the tab, where the element ids the
 * view marks are known; the preview draws no pins.
 */
export function InlineSurface({
  surface,
  versions,
  comments = [],
  onOpen,
  onComment,
  onAction,
  height = 420,
  children,
}: {
  surface: Surface
  /** Every version of this surface, newest first, for the frame's picker. */
  versions: readonly Surface[]
  comments?: readonly SurfaceComment[]
  /** Where the frame opens; a version picked inline opens the tab at it. */
  onOpen: (surfaceId: string, version?: number) => void
  onComment: (comment: { elementId: string; text: string }) => void
  onAction?: (action: { elementId: string; name: string; params: Record<string, unknown> }) => void
  height?: number
  /** The surface as its renderer draws it; without it the frame says nothing drew it. */
  children?: ReactNode
}) {
  return (
    <View marginTop={13} width="100%">
      <View flexDirection="row" alignItems="center" gap={8} marginBottom={7}>
        <Text
          fontFamily="mono"
          fontSize={8.5}
          lineHeight="8.5px"
          fontWeight="600"
          letterSpacing={1.19}
          textTransform="uppercase"
          color={palette.can}
        >
          inline surface
        </Text>
        <Text
          flexShrink={1}
          fontFamily="mono"
          fontSize={11}
          lineHeight="13px"
          color={palette.muted}
          numberOfLines={1}
        >
          {surface.id}
        </Text>
        <View
          {...pressable(() => onOpen(surface.id, surface.version), "open in tab")}
          backgroundColor={palette.canSoft}
          borderRadius={5}
          paddingVertical={3}
          paddingHorizontal={6}
        >
          <Text
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="8.5px"
            fontWeight="600"
            letterSpacing={0.85}
            textTransform="uppercase"
            color={palette.can}
          >
            open in tab
          </Text>
        </View>
      </View>
      <View maxHeight={height} overflow="hidden" borderRadius={9} borderWidth={1} borderColor={palette.line}>
        <SurfaceFrame
          surface={surface}
          elementIds={[]}
          versions={versions}
          comments={comments}
          onPickVersion={(version) => onOpen(surface.id, version)}
          onComment={onComment}
          onAction={onAction}
        >
          {children}
        </SurfaceFrame>
      </View>
    </View>
  )
}

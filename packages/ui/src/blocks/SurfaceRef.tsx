import { Text, View } from "tamagui"

import { pressable } from "../shell/pressable"
import { palette } from "../theme"
import type { SurfaceRefProps } from "./types"

/**
 * A reference to a surface in the chat (§6): which page it is and, when the part
 * names one, which version. Alone it is a chip; given `onOpen` it is also the
 * way back to the tab that shows it.
 */
export function SurfaceRefBlock({
  surfaceId,
  version,
  onOpen,
}: SurfaceRefProps & { onOpen?: (surfaceId: string, version?: number) => void }) {
  return (
    <View
      flexDirection="row"
      alignItems="center"
      gap={8}
      marginTop={13}
      minHeight={32}
      maxWidth="100%"
      alignSelf="flex-start"
      paddingVertical={5}
      paddingHorizontal={9}
      backgroundColor={palette.card}
      borderWidth={1}
      borderColor={palette.line}
      borderLeftWidth={2}
      borderLeftColor={palette.can}
      borderRadius={8}
    >
      <Text
        fontFamily="mono"
        fontSize={8.5}
        lineHeight="8.5px"
        fontWeight="600"
        letterSpacing={1.19}
        textTransform="uppercase"
        color={palette.can}
      >
        surface
      </Text>
      <Text
        flexShrink={1}
        fontFamily="mono"
        fontSize={11}
        lineHeight="13px"
        color={palette.ink}
        numberOfLines={1}
      >
        {surfaceId}
      </Text>
      {version === undefined ? null : (
        <Text
          fontFamily="mono"
          fontSize={9}
          lineHeight="9px"
          fontWeight="600"
          color={palette.muted}
          backgroundColor={palette.paper2}
          borderRadius={4}
          paddingVertical={2}
          paddingHorizontal={4}
        >
          v{version}
        </Text>
      )}
      {onOpen === undefined ? null : (
        <View
          {...pressable(() => onOpen(surfaceId, version), `open surface ${surfaceId}`)}
          paddingVertical={3}
          paddingHorizontal={6}
          backgroundColor={palette.canSoft}
          borderRadius={5}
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
            open
          </Text>
        </View>
      )}
    </View>
  )
}

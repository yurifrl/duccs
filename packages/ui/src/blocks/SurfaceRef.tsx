import { Text } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { SurfaceRefProps } from "./types"

/** A reference to a surface: which page, and which version of it. */
export function SurfaceRefBlock({ surfaceId, version }: SurfaceRefProps) {
  return (
    <Block kind="surface">
      <Text
        alignSelf="flex-start"
        fontFamily="mono"
        fontSize={11}
        lineHeight="11px"
        color={palette.slate}
        backgroundColor={palette.card}
        borderWidth={1}
        borderColor={palette.line2}
        borderRadius={7}
        paddingVertical={5}
        paddingHorizontal={8}
      >
        {`surface ${surfaceId} · v${version}`}
      </Text>
    </Block>
  )
}

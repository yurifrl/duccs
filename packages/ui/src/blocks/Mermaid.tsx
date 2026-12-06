import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { MermaidProps } from "./types"

/** Mermaid source kept verbatim: there is no client-side renderer for it. */
export function MermaidBlock({ source }: MermaidProps) {
  return (
    <Block kind="mermaid" note="source kept">
      <View
        backgroundColor={palette.card}
        borderWidth={1}
        borderColor={palette.line}
        borderRadius={9}
        paddingVertical={10}
        paddingHorizontal={12}
        overflow="hidden"
      >
        <Text
          fontFamily="mono"
          fontSize={11.5}
          lineHeight="19.6px"
          color={palette.ink}
          whiteSpace="pre"
        >
          {source}
        </Text>
      </View>
    </Block>
  )
}

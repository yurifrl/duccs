import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { StatsProps } from "./types"

/** A stat row: big numbers, small labels, one line. */
export function StatsBlock({ items }: StatsProps) {
  return (
    <Block kind="stats">
      <View flexDirection="row">
        {items.map((item, index) => (
          <View
            key={index}
            flex={1}
            paddingHorizontal={14}
            paddingLeft={index === 0 ? 2 : 14}
            borderLeftWidth={index === 0 ? 0 : 1}
            borderLeftColor={palette.line}
          >
            <Text fontFamily="sans" fontSize={27} lineHeight="30px" fontWeight="700" color={palette.ink}>
              {item.value}
            </Text>
            <Text
              marginTop={5}
              fontFamily="mono"
              fontSize={8.5}
              lineHeight="13px"
              fontWeight="500"
              letterSpacing={0.68}
              textTransform="uppercase"
              color={palette.faint}
            >
              {item.label}
            </Text>
          </View>
        ))}
      </View>
    </Block>
  )
}

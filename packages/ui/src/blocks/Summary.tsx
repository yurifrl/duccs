import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { SummaryProps } from "./types"

/** A summary: a title and a short ordered list, one idea per line. */
export function SummaryBlock({ title, items }: SummaryProps) {
  return (
    <Block kind="summary">
      <Text
        fontFamily="mono"
        fontSize={10}
        fontWeight="600"
        letterSpacing={1}
        textTransform="uppercase"
        color={palette.muted}
      >
        {title}
      </Text>
      <View marginTop={9} gap={9}>
        {items.map((item, index) => (
          <View key={index} flexDirection="row" gap={10} alignItems="flex-start">
            <View
              width={16}
              height={16}
              borderRadius={8}
              marginTop={1}
              alignItems="center"
              justifyContent="center"
              backgroundColor={palette.accentSoft}
            >
              <Text fontFamily="mono" fontSize={8} fontWeight="700" color={palette.accentDark}>
                {index + 1}
              </Text>
            </View>
            <Text flex={1} fontFamily="sans" fontSize={12.5} lineHeight="19.4px" color={palette.slate}>
              {item}
            </Text>
          </View>
        ))}
      </View>
    </Block>
  )
}

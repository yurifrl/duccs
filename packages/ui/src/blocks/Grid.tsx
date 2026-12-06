import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { GridProps } from "./types"

/** A grid of titled cells: two up, or four across. */
export function GridBlock({ layout, items }: GridProps) {
  const four = layout === "4up"
  return (
    <Block kind="grid" note={layout}>
      <View
        display="grid"
        gridTemplateColumns={four ? "repeat(4,1fr)" : "1fr 1fr"}
        gap={8}
      >
        {items.map((item, index) => (
          <View
            key={index}
            borderWidth={1}
            borderColor={palette.line}
            borderRadius={8}
            backgroundColor={palette.card}
            paddingVertical={four ? 10 : 9}
            paddingHorizontal={four ? 8 : 10}
            alignItems={four ? "center" : "stretch"}
          >
            <Text
              textAlign={four ? "center" : "left"}
              fontFamily="mono"
              fontSize={11}
              lineHeight="14.3px"
              fontWeight="600"
              letterSpacing={0.22}
              color={palette.ink}
            >
              {item.title}
            </Text>
            <Text
              marginTop={4}
              textAlign={four ? "center" : "left"}
              fontFamily="sans"
              fontSize={10.5}
              lineHeight="15.75px"
              color={palette.faint}
            >
              {item.detail}
            </Text>
          </View>
        ))}
      </View>
    </Block>
  )
}

import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { SlidesProps } from "./types"

/** One slide of a deck: a dark card with a kicker, a title and a footer. */
export function SlidesBlock({ deck, slide, total, title, kicker, foot }: SlidesProps) {
  return (
    <Block kind={`slides · ${slide}/${total}`} note={deck}>
      <View
        backgroundColor={palette.railBg}
        borderRadius={8}
        paddingTop={15}
        paddingBottom={13}
        paddingHorizontal={17}
        minHeight={118}
        justifyContent="space-between"
        gap={14}
      >
        <View>
          <Text
            fontFamily="mono"
            fontSize={7.5}
            lineHeight="10.5px"
            fontWeight="600"
            letterSpacing={1.2}
            textTransform="uppercase"
            color={palette.faint}
          >
            {kicker}
          </Text>
          <Text
            marginTop={1}
            fontFamily="sans"
            fontWeight="700"
            fontSize={19}
            lineHeight="23.75px"
            letterSpacing={-0.19}
            color={palette.ink}
          >
            {title}
          </Text>
        </View>
        <View flexDirection="row" justifyContent="space-between" gap={12}>
          <Text
            fontFamily="mono"
            fontSize={8}
            lineHeight="11.2px"
            letterSpacing={0.64}
            fontWeight="500"
            color={palette.faint}
          >
            {slide} / {total}
          </Text>
          <Text
            fontFamily="mono"
            fontSize={8}
            lineHeight="11.2px"
            letterSpacing={0.64}
            fontWeight="500"
            color={palette.faint}
          >
            {foot}
          </Text>
        </View>
      </View>
    </Block>
  )
}

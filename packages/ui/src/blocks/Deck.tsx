import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { DeckProps } from "./types"

/** A deck card: where you are in a talk, and what it asks next. */
export function DeckBlock({ title, progress, question, chips }: DeckProps) {
  const match = progress.match(/\d+/)
  const percent = Math.min(100, Math.max(0, match ? Number(match[0]) : 30))
  return (
    <Block kind="deck" note={progress}>
      <View
        backgroundColor={palette.card}
        borderWidth={1}
        borderColor={palette.line2}
        borderRadius={9}
        paddingVertical={11}
        paddingHorizontal={12}
      >
        <View flexDirection="row" alignItems="baseline" gap={12}>
          <Text
            flexShrink={1}
            fontFamily="serif"
            fontSize={13.5}
            lineHeight="17.55px"
            fontWeight="500"
            color={palette.ink}
          >
            {title}
          </Text>
          <Text
            marginLeft="auto"
            flexShrink={1}
            numberOfLines={1}
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="8.5px"
            fontWeight="500"
            letterSpacing={0.68}
            textTransform="uppercase"
            color={palette.faint}
          >
            {question}
          </Text>
        </View>
        <View
          height={6}
          borderRadius={3}
          backgroundColor="#eee7da"
          marginTop={11}
          marginBottom={9}
          overflow="hidden"
        >
          <View
            width={`${percent}%`}
            height="100%"
            borderRadius={3}
            backgroundColor={palette.accent}
          />
        </View>
        <View flexDirection="row" flexWrap="wrap" gap={6}>
          {chips.map((chip, index) => (
            <Text
              key={index}
              fontFamily="mono"
              fontSize={8.5}
              lineHeight="11.9px"
              letterSpacing={0.51}
              fontWeight="500"
              color={palette.muted}
              backgroundColor={palette.youSoft}
              borderRadius={4}
              paddingVertical={3}
              paddingHorizontal={6}
            >
              {chip}
            </Text>
          ))}
        </View>
      </View>
    </Block>
  )
}

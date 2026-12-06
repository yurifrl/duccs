import { Text } from "tamagui"

import { markedText } from "../marks"
import { palette } from "../theme"
import type { TextProps } from "./types"

/** A text part: paragraphs split on blank lines, every line through the marks. */
export function TextBlock({ text }: TextProps) {
  const paragraphs = text.split(/\n{2,}/)
  return (
    <Text
      fontFamily="sans"
      fontSize={13}
      lineHeight="21.06px"
      color={palette.slate}
      whiteSpace="pre-wrap"
    >
      {paragraphs.map((paragraph, index) => (
        <Text key={index} display="block" marginTop={index === 0 ? 0 : 7}>
          {markedText(paragraph)}
        </Text>
      ))}
    </Text>
  )
}

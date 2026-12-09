import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { CodeProps } from "./types"

/**
 * A code listing: a language label, numbered lines, and line notes. A note sits beside its line;
 * narrow, it drops under the line and the listing scrolls sideways instead of cutting long lines.
 */
export function CodeBlock({ lang, file, lines, notes }: CodeProps) {
  const noteAt = new Map((notes ?? []).map((note) => [note.line, note.text]))
  const label = [lang, file].filter(Boolean).join(" · ")
  return (
    <Block kind={label || "code"}>
      <View
        backgroundColor={palette.railBg}
        borderRadius={8}
        paddingVertical={8}
        overflow="hidden"
        overflowX={{ default: "hidden", narrow: "auto" }}
      >
        {lines.map((line, index) => {
          const note = noteAt.get(index + 1)
          return (
            <View key={index} flexDirection="row" flexWrap={{ default: "nowrap", narrow: "wrap" }} columnGap={10} paddingHorizontal={12}>
              <Text
                width={15}
                textAlign="right"
                fontFamily="mono"
                fontSize={11.5}
                lineHeight="19.5px"
                color={palette.faint}
              >
                {index + 1}
              </Text>
              <Text
                flex={1}
                fontFamily="mono"
                fontSize={11.5}
                lineHeight="19.5px"
                color={palette.slate}
                whiteSpace="pre"
              >
                {line}
              </Text>
              {note ? (
                <Text
                  fontFamily="mono"
                  fontSize={8.5}
                  color={palette.faint}
                  width={{ default: "auto", narrow: "100%" }}
                  paddingLeft={{ default: 0, narrow: 25 }}
                  paddingBottom={{ default: 0, narrow: 6 }}
                >
                  {note}
                </Text>
              ) : null}
            </View>
          )
        })}
      </View>
    </Block>
  )
}

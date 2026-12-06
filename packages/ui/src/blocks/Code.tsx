import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { CodeProps } from "./types"

/** A code listing: a language label, numbered lines, and line notes. */
export function CodeBlock({ lang, file, lines, notes }: CodeProps) {
  const noteAt = new Map((notes ?? []).map((note) => [note.line, note.text]))
  const label = [lang, file].filter(Boolean).join(" · ")
  return (
    <Block kind={label || "code"}>
      <View
        background="#fbf9f3"
        borderWidth={1}
        borderColor={palette.line}
        borderRadius={9}
        paddingVertical={8}
        overflow="hidden"
      >
        {lines.map((line, index) => {
          const note = noteAt.get(index + 1)
          return (
            <View key={index} flexDirection="row" gap={10} paddingHorizontal={12}>
              <Text
                width={15}
                textAlign="right"
                fontFamily="mono"
                fontSize={11.5}
                lineHeight="19.5px"
                color="#b9b09e"
              >
                {index + 1}
              </Text>
              <Text
                flex={1}
                fontFamily="mono"
                fontSize={11.5}
                lineHeight="19.5px"
                color="#3f3a31"
                whiteSpace="pre"
              >
                {line}
              </Text>
              {note ? (
                <Text fontFamily="mono" fontSize={8.5} color={palette.faint}>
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

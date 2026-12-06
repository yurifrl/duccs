import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { FileProps } from "./types"

/** A file part: the name, its type, and where it lives. */
export function FileBlock({ filename, mediaType, url }: FileProps) {
  return (
    <Block kind="file">
      <View
        flexDirection="row"
        alignItems="center"
        gap={8}
        backgroundColor={palette.card}
        borderWidth={1}
        borderColor={palette.line2}
        borderRadius={7}
        paddingVertical={5}
        paddingHorizontal={8}
      >
        <Text
          fontFamily="mono"
          fontSize={11}
          lineHeight="11px"
          fontWeight="600"
          color={palette.ink}
        >
          {filename}
        </Text>
        <Text fontFamily="mono" fontSize={9} lineHeight="11.7px" color={palette.faint}>
          {mediaType}
        </Text>
        <Text
          marginLeft="auto"
          flexShrink={1}
          numberOfLines={1}
          fontFamily="mono"
          fontSize={9}
          lineHeight="11.7px"
          color={palette.accentDark}
        >
          {url}
        </Text>
      </View>
    </Block>
  )
}

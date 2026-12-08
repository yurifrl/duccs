import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { VideoProps } from "./types"

/** A video stand-in: the poster is never fetched, so the frame carries the clock. */
export function VideoBlock({ provider, title, duration }: VideoProps) {
  const minutes = Math.floor(duration / 60)
  const seconds = Math.floor(duration % 60)
  const clock = `${minutes}:${String(seconds).padStart(2, "0")}`
  return (
    <Block kind={`video · ${provider}`} note={title}>
      <View
        height={190}
        maxHeight={190}
        borderRadius={8}
        overflow="hidden"
        backgroundColor={palette.railBg}
        alignItems="center"
        justifyContent="center"
        position="relative"
      >
        <View
          width={40}
          height={40}
          borderRadius={20}
          alignItems="center"
          justifyContent="center"
          backgroundColor={palette.ink}
        >
          <Text fontSize={12} color={palette.paper}>
            ▶
          </Text>
        </View>
        <View
          position="absolute"
          bottom={8}
          right={9}
          backgroundColor={palette.dockShadow}
          borderRadius={4}
          paddingVertical={3}
          paddingHorizontal={5}
        >
          <Text
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="8.5px"
            letterSpacing={0.51}
            fontWeight="600"
            color={palette.ink}
          >
            {clock}
          </Text>
        </View>
      </View>
    </Block>
  )
}

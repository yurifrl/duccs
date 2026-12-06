import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"

/** A Kicker: the small uppercase mono label every panel carries. */
export function Kicker({ children }: { children: ReactNode }) {
  return (
    <Text
      fontFamily="mono"
      fontSize={9.5}
      lineHeight="13px"
      fontWeight="600"
      letterSpacing={1.4}
      textTransform="uppercase"
      color={palette.faint}
      margin={0}
    >
      {children}
    </Text>
  )
}

/**
 * The frame every catalog block shares (§6): the component's name, an optional
 * note beside it, the body, and a caption line underneath.
 */
export function Block({
  kind,
  note,
  cap,
  children,
}: {
  kind: string
  note?: string
  cap?: string
  children: ReactNode
}) {
  return (
    <View
      borderWidth={1}
      borderColor={palette.line}
      borderRadius={11}
      backgroundColor={palette.codeBg}
      padding={13}
      marginTop={13}
    >
      <View flexDirection="row" alignItems="center" gap={8} marginBottom={10}>
        <Text
          fontFamily="mono"
          fontSize={8.5}
          fontWeight="600"
          letterSpacing={0.94}
          textTransform="uppercase"
          color={palette.hunkFg}
        >
          {kind}
        </Text>
        {note === undefined ? null : (
          <Text
            fontFamily="mono"
            fontSize={8.5}
            fontWeight="500"
            letterSpacing={0.34}
            color={palette.faint}
          >
            {note}
          </Text>
        )}
      </View>
      {children}
      {cap === undefined ? null : (
        <Text
          marginTop={9}
          fontFamily="mono"
          fontSize={8.5}
          lineHeight="14px"
          letterSpacing={0.68}
          textTransform="uppercase"
          color={palette.faint}
        >
          {cap}
        </Text>
      )}
    </View>
  )
}

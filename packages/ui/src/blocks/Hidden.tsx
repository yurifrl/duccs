import type { MessagePart } from "@duck/contracts"
import { useState } from "react"
import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import type { HiddenProps } from "./types"

/** A hidden message: collapsed to a strip until it is opened. */
export function HiddenBlock({
  title,
  promise,
  wraps,
  renderPart,
}: HiddenProps & { renderPart: (part: MessagePart) => ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <View
      marginTop={13}
      borderWidth={1}
      borderStyle={open ? "solid" : "dashed"}
      borderColor={palette.line2}
      borderRadius={10}
      backgroundColor={open ? palette.card : palette.codeBg}
      overflow="hidden"
    >
      <View
        flexDirection="row"
        alignItems="center"
        gap={10}
        paddingVertical={11}
        paddingHorizontal={13}
        cursor="pointer"
        role="button"
        aria-expanded={open}
        onPress={() => setOpen(!open)}
      >
        <Text
          fontFamily="mono"
          fontSize={7.5}
          lineHeight="7.5px"
          fontWeight="600"
          letterSpacing={0.75}
          textTransform="uppercase"
          color={palette.faint}
          backgroundColor={palette.card}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={4}
          paddingVertical={3}
          paddingHorizontal={5}
        >
          hidden
        </Text>
        <Text
          flexShrink={1}
          numberOfLines={1}
          fontFamily="sans"
          fontSize={12.5}
          lineHeight="16.25px"
          fontWeight="600"
          color={palette.ink}
        >
          {title}
        </Text>
        {promise ? (
          <Text
            flexShrink={1}
            numberOfLines={1}
            fontFamily="mono"
            fontSize={9.5}
            lineHeight="9.5px"
            fontWeight="500"
            letterSpacing={0.19}
            color={palette.faint}
          >
            {promise}
          </Text>
        ) : null}
        <Text
          marginLeft="auto"
          fontFamily="mono"
          fontSize={9}
          lineHeight="9px"
          letterSpacing={0.9}
          fontWeight="600"
          textTransform="uppercase"
          color={palette.muted}
        >
          {open ? "close" : "open"}
        </Text>
      </View>
      {open ? (
        <View
          gap={0}
          paddingHorizontal={13}
          paddingBottom={13}
          paddingTop={12}
          borderWidth={0}
          borderTopWidth={1}
          borderStyle="dashed"
          borderTopColor={palette.line2}
        >
          {wraps.map((part, index) => (
            <View key={index}>{renderPart(part)}</View>
          ))}
        </View>
      ) : null}
    </View>
  )
}

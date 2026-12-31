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
      borderStyle="solid"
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
        <View flex={1} minWidth={0}>
          <Text fontFamily="sans" fontSize={13} lineHeight="18px" fontWeight="600" color={palette.ink}>
            {title}
          </Text>
          {promise && (
            <Text fontFamily="sans" fontSize={12} lineHeight="17px" color={palette.muted}>
              {promise}
            </Text>
          )}
        </View>
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke={palette.muted}
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d={open ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} />
        </svg>
      </View>
      {open ? (
        <View
          gap={0}
          paddingHorizontal={13}
          paddingBottom={13}
          paddingTop={12}
          borderWidth={0}
          borderTopWidth={1}
          borderStyle="solid"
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

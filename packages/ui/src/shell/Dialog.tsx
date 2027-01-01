import { type ReactNode, useEffect } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

/**
 * A titled dialog over the page: its body scrolls, its footer stays. Escape, the × and a press
 * beside it all close it, and none of them does while it is busy.
 */
export function Dialog({
  label,
  title,
  busy = false,
  onClose,
  footer,
  width = 440,
  children,
}: {
  /** What a screen reader calls the dialog. */
  label: string
  title: string
  busy?: boolean
  onClose: () => void
  footer?: ReactNode
  /** For a form that needs more room than the usual one. */
  width?: number
  children: ReactNode
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return
      onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

  return (
    <View
      position="fixed"
      top={0}
      right={0}
      bottom={0}
      left={0}
      zIndex={60}
      alignItems="center"
      justifyContent="center"
      backgroundColor="rgba(0,0,0,0.6)"
      onClick={() => {
        if (!busy) onClose()
      }}
    >
      <View
        role="dialog"
        aria-modal
        aria-label={label}
        width={width}
        maxWidth="calc(100vw - 32px)"
        maxHeight="85vh"
        flexDirection="column"
        backgroundColor={palette.paper2}
        borderWidth={1}
        borderColor={palette.line}
        borderRadius={12}
        overflow="hidden"
        boxShadow={`0 24px 70px -20px ${palette.dockShadow}`}
        onClick={(event) => event.stopPropagation()}
      >
        <View
          flexDirection="row"
          alignItems="center"
          justifyContent="space-between"
          gap={12}
          paddingTop={16}
          paddingHorizontal={20}
          paddingBottom={0}
        >
          <Text fontFamily="sans" fontSize={16} lineHeight="22px" fontWeight="600" color={palette.ink}>
            {title}
          </Text>
          <Text
            width={24}
            height={24}
            lineHeight="24px"
            textAlign="center"
            fontFamily="sans"
            fontSize={18}
            color={{ default: palette.faint, hover: palette.ink }}
            {...pressable(() => {
              if (!busy) onClose()
            }, "close")}
          >
            ×
          </Text>
        </View>

        <View
          paddingTop={16}
          paddingHorizontal={20}
          paddingBottom={20}
          gap={18}
          overflowY="auto"
          flexShrink={1}
          minHeight={0}
        >
          {children}
        </View>

        {footer === undefined ? null : (
          <View
            flexDirection="row"
            justifyContent="flex-end"
            alignItems="center"
            paddingVertical={14}
            paddingHorizontal={20}
            backgroundColor={palette.paper2}
            borderTopWidth={1}
            borderTopColor={palette.line}
          >
            {footer}
          </View>
        )}
      </View>
    </View>
  )
}

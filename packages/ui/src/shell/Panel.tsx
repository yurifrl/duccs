import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

/** The width a right-hand panel takes from the stage while it is open (§6). */
export const SIDE_PANEL_WIDTH = 392

export type PanelProps = {
  /** The one word over the panel's title, painted upper case. */
  kicker: string
  /** The line under the kicker, naming what the panel is showing. */
  title: ReactNode
  /**
   * How far the panel's own top edge sits below the window's (§6): a page with a strip along its
   * top keeps the strip's height clear, so the header is not the row the strip paints over.
   */
  topInset?: number
  /** What the close button says, so a screen reader names the panel it shuts. */
  closeLabel: string
  onClose: () => void
  /** The scrolling part between the header and the footer. */
  children: ReactNode
  /** The row held under the body: a reply box, or the field that adds a path. */
  footer?: ReactNode
}

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.33,
  textTransform: "uppercase",
  color: palette.faint,
} as const

/**
 * The column at the right of the channel (§6): a kicker, a title, one close button, a scrolling
 * body and an optional footer. The thread and the files panel both are one of these, so the two
 * cannot drift apart in width, spacing or the way they leave the stage.
 */
export function Panel({
  kicker,
  title,
  topInset = 0,
  closeLabel,
  onClose,
  children,
  footer,
}: PanelProps) {
  return (
    // Narrow, there is no column to give it, so it lies over the page at its own width; on a phone
    // that is the whole screen, measured without the browser's own bars so the footer shows.
    <View
      role="region"
      aria-label={`${typeof title === "string" ? title : kicker} panel`}
      height={{ default: "100vh", narrow: "100dvh" }}
      minHeight={0}
      flexDirection="column"
      backgroundColor={palette.paper}
      borderLeftWidth={1}
      borderLeftColor={palette.line2}
      position={{ default: "static", narrow: "fixed" }}
      top={0}
      right={0}
      zIndex={{ default: "unset", narrow: 30 }}
      width={{ default: "auto", narrow: SIDE_PANEL_WIDTH, phone: "100%" }}
      paddingTop={topInset}
    >
      <View
        flexDirection="row"
        alignItems="flex-start"
        justifyContent="space-between"
        gap={12}
        paddingTop={16}
        paddingHorizontal={16}
        paddingBottom={12}
        borderBottomWidth={1}
        borderBottomColor={palette.line}
      >
        <View flex={1} minWidth={0}>
          <Text {...KICKER}>{kicker}</Text>
          <Text marginTop={5} fontSize={11.5} lineHeight="16.675px" color={palette.faint}>
            {title}
          </Text>
        </View>

        <View
          {...pressable(onClose, closeLabel)}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={5}
          paddingVertical={5}
          paddingHorizontal={6}
          backgroundColor={palette.card}
        >
          <Text
            fontFamily="mono"
            fontSize={8.5}
            lineHeight="8.5px"
            fontWeight="600"
            letterSpacing={0.68}
            textTransform="uppercase"
            color={palette.faint}
          >
            ×
          </Text>
        </View>
      </View>

      <View
        flex={1}
        overflow="auto"
        flexDirection="column"
        gap={13}
        paddingTop={14}
        paddingHorizontal={16}
        paddingBottom={10}
      >
        {children}
      </View>

      {footer === undefined ? null : (
        <View
          paddingTop={11}
          paddingHorizontal={14}
          paddingBottom={14}
          borderTopWidth={1}
          borderTopColor={palette.line}
          backgroundColor={palette.paper}
        >
          {footer}
        </View>
      )}
    </View>
  )
}

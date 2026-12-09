import type { ConnectionState } from "@duck/contracts"

import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

/** The four sections the rail switches between (§11). */
export type RailSection = "channels" | "library" | "market" | "settings"

const DOT_COLOR: Record<ConnectionState, string> = {
  live: palette.dotOn,
  connecting: palette.faint,
  offline: palette.dangerFg,
  refused: palette.warnFg,
}

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  live: "connected",
  connecting: "connecting",
  offline: "not connected",
  refused: "refused: the core will not serve this client",
}

const SECTIONS: { id: RailSection; label: string; icon: string[] }[] = [
  {
    id: "channels",
    label: "channels",
    icon: [
      "M3.5 5.2A2.2 2.2 0 0 1 5.7 3h8.6a2.2 2.2 0 0 1 2.2 2.2v6.1a2.2 2.2 0 0 1-2.2 2.2H9l-3.4 2.6v-2.6h-.1a2.2 2.2 0 0 1-2-2.2z",
      "M6.4 7.2h7.2M6.4 10h4.6",
    ],
  },
  {
    id: "library",
    label: "library of ducks",
    icon: [
      "M4 5.2A1.7 1.7 0 0 1 5.7 3.5h4.8v13H5.7A1.7 1.7 0 0 1 4 14.8z",
      "M10.5 3.5h3.8A1.7 1.7 0 0 1 16 5.2v9.6a1.7 1.7 0 0 1-1.7 1.7h-3.8",
    ],
  },
  {
    id: "market",
    label: "marketplace",
    icon: [
      "M4.4 7h11.2l-1 8.2a1.6 1.6 0 0 1-1.6 1.4H7a1.6 1.6 0 0 1-1.6-1.4z",
      "M7.4 7V5.6a2.6 2.6 0 0 1 5.2 0V7",
    ],
  },
  {
    id: "settings",
    label: "settings",
    icon: [
      "M3.5 6.5h7M14.5 6.5h2M3.5 13.5h2M9.5 13.5h7",
      "M10.5 6.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M5.5 13.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
    ],
  },
]

/** How tall the rail is when it lies along the top; what sticks under it stops this far down. */
export const RAIL_BAR_HEIGHT = 56

/**
 * The icon rail: the app's sections and the one connection light. A column down the left edge,
 * and a bar along the top when the screen is narrow. A refused session says what the core gave
 * as its reason, when it gave one (§11).
 */
 */
export function Rail({
  section,
  connection,
  detail,
  onSection,
}: {
  section: RailSection
  connection: ConnectionState
  /** The core's own words for the state it reported, when it reported any (§11). */
  detail?: string
  onSection: (next: RailSection) => void
}) {
  const label =
    connection === "refused" && detail !== undefined && detail !== ""
      ? `refused: ${detail}`
      : CONNECTION_LABEL[connection]
  return (
    <View
      role="navigation"
      aria-label="sections"
      flexDirection={{ default: "column", narrow: "row" }}
      alignItems="center"
      backgroundColor={palette.railBg}
      color={palette.railInk}
      gap={8}
      paddingTop={8}
      paddingBottom={{ default: 12, narrow: 8 }}
      width={{ default: 48, narrow: "100%" }}
      paddingHorizontal={{ default: 0, narrow: 12 }}
      position="sticky"
      top={0}
      height={{ default: "100vh", narrow: RAIL_BAR_HEIGHT }}
      zIndex={20}
      flexShrink={0}
    >
      <View
        alignItems="center"
        justifyContent="center"
        width={40}
        height={40}
        borderRadius={16}
        backgroundColor={palette.railLogo}
        marginBottom={{ default: 8, narrow: 0 }}
        marginRight={{ default: 0, narrow: 6 }}
        aria-hidden
      >
        <Text
          fontFamily="sans"
          fontSize={16}
          lineHeight="16px"
          fontWeight="700"
          color={palette.ink}
        >
          d
        </Text>
      </View>

      {SECTIONS.map((item) => {
        const on = item.id === section
        return (
          <View
            key={item.id}
            width={40}
            height={40}
            alignItems="center"
            justifyContent="center"
            borderRadius={on ? 8 : 16}
            backgroundColor={{ default: on ? palette.railOn : palette.paper, hover: on ? palette.railOn : palette.railHover }}
            color={{ default: on ? palette.railOnFg : palette.railFg, hover: on ? palette.railOnFg : palette.railHoverFg }}
            {...pressable(() => onSection(item.id), item.label, on)}
          >
            <svg
              viewBox="0 0 20 20"
              width={20}
              height={20}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              {item.icon.map((d) => (
                <path key={d} d={d} />
              ))}
            </svg>
          </View>
        )
      })}

      <View flex={1} />

      <View
        alignItems="center"
        justifyContent="center"
        width={32}
        height={26}
        aria-label={label}
      >
        <View
          alignItems="center"
          justifyContent="center"
          width={12}
          height={12}
          borderRadius={6}
          backgroundColor={DOT_COLOR[connection]}
          opacity={0.18}
        >
          <View width={6} height={6} borderRadius={3} backgroundColor={DOT_COLOR[connection]} opacity={1} />
        </View>
      </View>
    </View>
  )
}

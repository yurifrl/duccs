import { useState } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

/** One thing the debug menu can do. */
export type DebugAction = {
  label: string
  /** A line under the label saying what it does. */
  note?: string
  run: () => void
}

/** The bug glyph on the blue debug button. */
function BugIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m8 2 1.88 1.88" />
      <path d="M14.12 3.88 16 2" />
      <path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" />
      <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
      <path d="M12 20v-9" />
      <path d="M6.53 9C4.6 8.8 3 7.1 3 5" />
      <path d="M6 13H2" />
      <path d="M3 21c0-2.1 1.7-3.9 3.8-4" />
      <path d="M20.97 5c0 2.1-1.6 3.8-3.5 4" />
      <path d="M22 13h-4" />
      <path d="M17.2 17c2.1.1 3.8 1.9 3.8 4" />
    </svg>
  )
}

/**
 * The debug control sits in the room toolbar or floats over standalone pages. Pressing it opens the debug views when `onOpen` is given; hovering shows the
 * debug actions menu. Nothing for debugging lives in the layout itself; with no actions it
 * draws nothing.
 */
export function DebugDot({
  actions,
  state,
  onOpen,
  top = false,
}: {
  actions: readonly DebugAction[]
  state?: string
  onOpen?: () => void
  top?: boolean
}) {
  const [open, setOpen] = useState(false)
  if (actions.length === 0 && onOpen === undefined) return null

  return (
    <View
      position={top ? "relative" : "fixed"}
      right={top ? undefined : 14}
      bottom={top ? undefined : 14}
      flexDirection={top ? "column-reverse" : "column"}
      zIndex={top ? 12 : 1000}
      alignItems="flex-end"
      gap={6}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {open ? (
        <View
          role="menu"
          position="absolute"
          right={0}
          top={top ? 32 : undefined}
          bottom={top ? undefined : 36}
          width="min(330px, 95vw)"
          aria-label="debug actions"
          minWidth={210}
          borderWidth={1}
          borderColor={palette.line2}
          borderRadius={10}
          backgroundColor={palette.paper2}
          padding={5}
          gap={1}
        >
          <Text
            fontFamily="sans"
            fontSize={11}
            lineHeight="16px"
            fontWeight="600"
            letterSpacing={1.1}
            textTransform="uppercase"
            color={palette.accentDark}
            paddingHorizontal={7}
            paddingTop={3}
            paddingBottom={4}
          >
            debug{state === undefined ? "" : ` · ${state}`}
          </Text>
          {actions.map((action) => (
            <View
              key={action.label}
              borderRadius={7}
              paddingHorizontal={7}
              paddingVertical={5}
              backgroundColor={{ default: "transparent", hover: palette.card }}
              {...pressable(action.run, action.label)}
            >
              <Text
                display="block"
                fontFamily="sans"
                fontSize={13}
                lineHeight="19px"
                fontWeight="600"
                color={palette.ink}
              >
                {action.label}
              </Text>
              {action.note === undefined ? null : (
                <Text display="block" fontSize={11} lineHeight="16px" color={palette.muted}>
                  {action.note}
                </Text>
              )}
            </View>
          ))}
        </View>
      ) : null}
      <View
        width={top ? 30 : 34}
        height={top ? 30 : 34}
        borderRadius={top ? 6 : 17}
        color={top ? palette.muted : palette.railOnFg}
        backgroundColor={top ? { default: "transparent", hover: palette.hoverRow } : palette.accent}
        alignItems="center"
        justifyContent="center"
        {...pressable(
          onOpen === undefined ? () => setOpen((shown) => !shown) : onOpen,
          onOpen === undefined ? "debug actions" : "open debug views",
          open,
        )}
      >
        <BugIcon />
      </View>
    </View>
  )
}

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

/** The colour of everything debug: nothing else in the app uses it, so it never reads as layout. */
const DEBUG = "#b0308a"

/**
 * The debug control (§11): one small round button floating over the corner of the window, in a
 * colour the app's own design never uses, that opens a list of debug actions when hovered or
 * pressed. Nothing for debugging lives in the layout itself; with no actions it draws nothing.
 */
export function DebugDot({ actions, state }: { actions: readonly DebugAction[]; state?: string }) {
  const [open, setOpen] = useState(false)
  if (actions.length === 0) return null

  return (
    <View
      position="fixed"
      right={14}
      bottom={14}
      zIndex={1000}
      alignItems="flex-end"
      gap={6}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {open ? (
        <View
          role="menu"
          aria-label="debug actions"
          minWidth={210}
          borderWidth={1}
          borderStyle="dashed"
          borderColor={DEBUG}
          borderRadius={10}
          backgroundColor={palette.paper2}
          padding={5}
          gap={1}
        >
          <Text fontFamily="mono" fontSize={8.5} lineHeight="12px" fontWeight="600" letterSpacing={1.1} textTransform="uppercase" color={DEBUG} paddingHorizontal={7} paddingTop={3} paddingBottom={4}>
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
              <Text display="block" fontFamily="mono" fontSize={10.5} lineHeight="14px" fontWeight="600" color={palette.ink}>
                {action.label}
              </Text>
              {action.note === undefined ? null : (
                <Text display="block" fontSize={10} lineHeight="14px" color={palette.muted}>
                  {action.note}
                </Text>
              )}
            </View>
          ))}
        </View>
      ) : null}
      <View
        width={22}
        height={22}
        borderRadius={11}
        borderWidth={1}
        borderStyle="dashed"
        borderColor={DEBUG}
        backgroundColor={palette.paper2}
        alignItems="center"
        justifyContent="center"
        opacity={open ? 1 : 0.55}
        {...pressable(() => setOpen((shown) => !shown), "debug actions", open)}
      >
        <View width={6} height={6} borderRadius={3} backgroundColor={DEBUG} />
      </View>
    </View>
  )
}

import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { NAME, NOTE } from "./page-parts"
import { pressable, switchable } from "./pressable"

export type DuckRowItem = { id: string; name: string; title: string; tint: Tint; bundled?: true }

export type LibraryDuck = DuckRowItem & { description: string }

/** The sidebar and the library offer the same two groups in the same order. */
export function libraryGroups<T extends LibraryDuck>(ducks: readonly T[]) {
  return {
    builtIn: ducks.filter((duck) => duck.bundled),
    personal: ducks.filter((duck) => !duck.bundled),
  }
}

/**
 * One duck as a list row: avatar, name and title, and a switch when the row has one.
 * A row with nothing to press keeps the same body but is not drawn as a button.
 */
export function DuckRow({
  duck,
  onPress,
  pressLabel,
  toggle,
  action,
}: {
  duck: DuckRowItem
  /** Pressing the avatar/name area. Left out when the row has nothing to press. */
  onPress?: () => void
  /** What pressing the avatar/name area is called. */
  pressLabel?: string
  /** Left out for a row with no switch, which has its one action instead. */
  toggle?: { on: boolean; label: string; onToggle: () => void }
  action?: ReactNode
}) {
  return (
    <View
      role="listitem"
      flexDirection="row"
      alignItems="center"
      gap={8}
      paddingVertical={5}
      paddingHorizontal={8}
      borderRadius={8}
      backgroundColor={{ default: "transparent", hover: palette.hoverRow }}
    >
      <View
        flexDirection="row"
        alignItems="center"
        gap={8}
        flex={1}
        minWidth={0}
        {...(onPress === undefined ? {} : pressable(onPress, pressLabel ?? `open ${duck.name}`))}
      >
        <Avatar name={duck.name} tint={duck.tint} />
        <View minWidth={0} flex={1}>
          <Text {...NAME} numberOfLines={1}>
            {duck.name}
          </Text>
          <Text display="block" {...NOTE} whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
            {duck.title}
          </Text>
        </View>
      </View>
      {toggle === undefined ? (
        action
      ) : (
        <View
          width={26}
          height={15}
          borderRadius={8}
          borderWidth={1}
          borderColor={toggle.on ? palette.accent : palette.line2}
          backgroundColor={toggle.on ? palette.accentSoft : palette.card}
          justifyContent="center"
          alignItems={toggle.on ? "flex-end" : "flex-start"}
          paddingHorizontal={2}
          {...switchable(toggle.onToggle, toggle.label, toggle.on)}
        >
          <View
            width={9}
            height={9}
            borderRadius={5}
            backgroundColor={toggle.on ? palette.accent : palette.faint}
          />
        </View>
      )}
    </View>
  )
}

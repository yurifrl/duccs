import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { pressable, switchable } from "./pressable"

/**
 * One duck as a list row: avatar, name and title, and a switch when the row has one.
 * A row with nothing to press (a system duck in the create-channel dialog) keeps the
 * same body but is not drawn as a button.
 */
export function DuckRow({
  duck,
  onPress,
  pressLabel,
  toggle,
}: {
  duck: { id: string; name: string; title: string; tint: Tint }
  /** Pressing the avatar/name area. Left out when the row has nothing to press. */
  onPress?: () => void
  /** What pressing the avatar/name area is called. */
  pressLabel?: string
  /** Left out for a row with no switch (a system duck). */
  toggle?: { on: boolean; label: string; onToggle: () => void }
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
        <View minWidth={0}>
          <Text display="block" fontSize={11.5} lineHeight="15px" fontWeight="600" color={palette.ink}>
            {duck.name}
          </Text>
          <Text
            display="block"
            fontSize={10}
            lineHeight="14px"
            color={palette.faint}
            whiteSpace="nowrap"
            overflow="hidden"
            textOverflow="ellipsis"
          >
            {duck.title}
          </Text>
        </View>
      </View>
      {toggle === undefined ? null : (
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
          <View width={9} height={9} borderRadius={5} backgroundColor={toggle.on ? palette.accent : palette.faint} />
        </View>
      )}
    </View>
  )
}

import { Text, View } from "tamagui"

import { palette } from "../theme"

/** The tints of the mock's avatars: you, then one per duck family. */
export type Tint = "you" | "duck" | "syn" | "dat" | "wat" | "can" | "htm" | "tra" | "edg" | "arc"

type TintColors = { color: string }

/** The tint table of §11; a duck's own color names its row. */
export const TINT_COLORS: Record<Tint, TintColors> = {
  you: { color: palette.youFg },
  duck: { color: palette.duck },
  syn: { color: palette.syn },
  dat: { color: palette.dat },
  wat: { color: palette.wat },
  can: { color: palette.can },
  htm: { color: palette.htm },
  tra: { color: palette.tra },
  edg: { color: palette.edg },
  arc: { color: palette.arc },
}

const SIZES = {
  md: { size: 25, fontSize: 9.5, radius: 12.5 },
  sm: { size: 24, fontSize: 9, radius: 12 },
  bub: { size: 18, fontSize: 7.5, radius: 9 },
} as const

/** The two letters a name shows: first letters of its first two words. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toLowerCase() ?? "")
    .join("")
}

/** A round initials chip; a duck's tint comes from its family (§3, §11). */
export function Avatar({ name, tint, size = "md" }: { name: string; tint: Tint; size?: keyof typeof SIZES }) {
  const colors = TINT_COLORS[tint]
  const box = SIZES[size]
  return (
    <View
      alignItems="center"
      justifyContent="center"
      flexShrink={0}
      width={box.size}
      height={box.size}
      borderRadius={box.radius}
      backgroundColor={palette.sendOff}
      aria-hidden
    >
      <Text
        fontFamily="mono"
        fontSize={box.fontSize}
        lineHeight={`${box.fontSize}px`}
        fontWeight="600"
        letterSpacing={0.2}
        color={colors.color}
      >
        {initials(name)}
      </Text>
    </View>
  )
}

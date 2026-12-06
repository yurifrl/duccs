import { Text, View } from "tamagui"

import { palette } from "../theme"

/** The tints of the mock's avatars: you, then one per duck family. */
export type Tint = "you" | "duck" | "syn" | "dat" | "wat" | "can" | "htm" | "tra" | "edg" | "arc"

type TintColors = { background: string; color: string; borderColor: string }

/** The tint table of §11; a duck's own color names its row. */
export const TINT_COLORS: Record<Tint, TintColors> = {
  you: { background: palette.youSoft, color: palette.youFg, borderColor: palette.youLine },
  duck: { background: palette.duckSoft, color: palette.duck, borderColor: "#cddfd4" },
  syn: { background: palette.synSoft, color: palette.syn, borderColor: "#eadcc5" },
  dat: { background: palette.datSoft, color: palette.dat, borderColor: "#d3e0e9" },
  wat: { background: palette.watSoft, color: palette.wat, borderColor: "#ecdfc2" },
  can: { background: palette.canSoft, color: palette.can, borderColor: "#e0d3ea" },
  htm: { background: palette.htmSoft, color: palette.htm, borderColor: "#ead3e0" },
  tra: { background: palette.traSoft, color: palette.tra, borderColor: "#ecd4ce" },
  edg: { background: palette.edgSoft, color: palette.edg, borderColor: "#dfe2cd" },
  arc: { background: palette.arcSoft, color: palette.arc, borderColor: "#eadfc9" },
}

const SIZES = {
  md: { size: 25, fontSize: 9.5, radius: 12.5 },
  sm: { size: 24, fontSize: 9, radius: 8 },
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
      backgroundColor={colors.background}
      borderWidth={1}
      borderColor={colors.borderColor}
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

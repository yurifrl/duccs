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

/** A duck's tint: never the person's own row (§3, §11). */
export type DuckTint = Exclude<Tint, "you">

/**
 * The colour a duck family is stored as (§3, §11). A duck's spec carries one of these, so the
 * roster, the sheet's swatches and the tint it is drawn in all name the same thing.
 */
export const DUCK_COLORS: Record<DuckTint, string> = {
  duck: "#2e6a4e",
  syn: "#8a5a24",
  dat: "#2f5d7c",
  wat: "#7b5b2e",
  can: "#6b4a86",
  htm: "#8a4a6b",
  tra: "#8d4a3d",
  edg: "#5a6b31",
  arc: "#9a7b3f",
}

/** The duck families the sheet offers, in the order it paints them (§3). */
export const DUCK_TINTS = Object.keys(DUCK_COLORS) as DuckTint[]

/**
 * The tint a stored colour names, and the first family for a colour that names none: a duck is
 * always drawn, so an unknown colour is read rather than refused (§3, §11).
 */
export function tintOf(color: string): DuckTint {
  const stored = color.toLowerCase()
  const named = DUCK_TINTS.find((tint) => DUCK_COLORS[tint] === stored)
  return named ?? "duck"
}

const SIZES = {
  profile: { size: 44, fontSize: 16, radius: 12 },
  message: { size: "var(--message-size, 33px)", fontSize: 13, radius: 9 },
  md: { size: 28, fontSize: 11, radius: 8 },
  sm: { size: 24, fontSize: 10, radius: 7 },
  bub: { size: 18, fontSize: 9, radius: 5 },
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

/** An initials chip; a duck's tint comes from its family (§3, §11). */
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
      backgroundColor={tint === "you" ? "#b66566" : palette.accent}
      style={{
        backgroundImage: `linear-gradient(145deg, color-mix(in srgb, ${colors.color} 33%, transparent), transparent)`,
      }}
      aria-hidden
    >
      <Text
        fontFamily="sans"
        fontSize={box.fontSize}
        lineHeight={`${box.fontSize}px`}
        fontWeight="600"
        letterSpacing={0.2}
        color={palette.sendOn}
      >
        {initials(name).toUpperCase()}
      </Text>
    </View>
  )
}

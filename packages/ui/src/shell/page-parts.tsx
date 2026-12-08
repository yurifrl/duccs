import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable, switchable } from "./pressable"

/**
 * The parts a settings-shaped page is built from (§3, §11): the text styles, the section, the
 * labelled field, the verbs and the one filled control. One definition each, so the settings page
 * and the providers page it opens read the same way.
 */

export const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.4,
  textTransform: "uppercase",
  color: palette.faint,
} as const

export const LABEL = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.94,
  textTransform: "uppercase",
  color: palette.faint,
} as const

export const NOTE = {
  fontSize: 11,
  lineHeight: "15.5px",
  color: palette.faint,
} as const

export const NAME = {
  fontSize: 13,
  lineHeight: "17.5px",
  fontWeight: "600",
  color: palette.ink,
} as const

export const MONO = {
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "15.5px",
  fontWeight: "600",
  color: palette.ink,
} as const

export const META = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "13px",
  letterSpacing: 0.28,
  color: palette.faint,
} as const

export const CHIP = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "9.5px",
  fontWeight: "600",
  letterSpacing: 0.57,
  textTransform: "uppercase",
} as const

export const LINK = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12px",
  fontWeight: "600",
  letterSpacing: 0.38,
  color: palette.muted,
} as const

export const EMPTY = {
  paddingVertical: 10,
  fontSize: 11.5,
  lineHeight: "16px",
  color: palette.faint,
} as const

export const FIELD = {
  minHeight: 32,
  paddingVertical: 7,
  paddingHorizontal: 9,
  backgroundColor: palette.card,
  borderWidth: 1,
  borderColor: palette.line2,
  borderRadius: 7,
  color: palette.ink,
  placeholderTextColor: palette.placeholder,
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "17px",
  outline: "none",
} as const

/** The name of a provider page, above the sections that describe it. */
export const TITLE = {
  fontSize: 15,
  lineHeight: "20px",
  fontWeight: "700",
  color: palette.ink,
} as const

/**
 * A section of the page: a mono kicker, an optional line of plain speech, a hairline above. A
 * section whose verb exists carries it on the right of its kicker ("Scan again", "Hide all").
 */
export function Section({
  kicker,
  note,
  action,
  children,
}: {
  kicker: string
  note?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <View borderTopWidth={1} borderTopColor={palette.line} paddingTop={14} marginTop={20}>
      <View flexDirection="row" alignItems="center" gap={8} marginBottom={note === undefined ? 12 : 5}>
        <Text {...KICKER} flex={1}>
          {kicker}
        </Text>
        {action}
      </View>
      {note === undefined ? null : (
        <Text {...NOTE} marginBottom={12} maxWidth={560}>
          {note}
        </Text>
      )}
      {children}
    </View>
  )
}

/** A labelled field: the visible name above the control, which also carries it in the tree. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View flexDirection="column" gap={5} flex={1} minWidth={0}>
      <Text {...LABEL}>{label}</Text>
      {children}
    </View>
  )
}

/** A choice that is on or off: it reports the state, it does not act as a plain button. */
export function ChipButton({
  label,
  on,
  onPress,
  disabled,
}: {
  label: string
  on: boolean
  onPress: () => void
  disabled: boolean
}) {
  return (
    <View
      {...pressable(
        () => {
          if (!disabled) onPress()
        },
        label,
        on,
      )}
      aria-disabled={disabled}
      borderWidth={1}
      borderColor={{ default: on ? palette.accentLine : palette.line2, hover: on ? palette.accent : palette.faint }}
      backgroundColor={on ? palette.accentSoft : palette.card}
      borderRadius={7}
      paddingVertical={5}
      paddingHorizontal={8}
      opacity={disabled ? 0.5 : 1}
    >
      <Text {...CHIP} color={on ? palette.accentDark : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/** A mono text control: a verb that belongs to one row. */
export function Verb({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string
  onPress: () => void
  disabled: boolean
  danger?: boolean
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      borderRadius={5}
      paddingVertical={4}
      paddingHorizontal={5}
      opacity={disabled ? 0.45 : 1}
      backgroundColor={{ hover: palette.line }}
    >
      <Text {...LINK} color={danger ? palette.tra : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/** The one filled control of the page. */
export function PrimaryButton({
  label,
  onPress,
  disabled,
}: {
  label: string
  onPress: () => void
  disabled: boolean
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      alignSelf="flex-start"
      borderWidth={1}
      borderColor={palette.accentLine}
      borderRadius={7}
      backgroundColor={{ default: palette.accent, hover: palette.accentDark }}
      paddingVertical={7}
      paddingHorizontal={12}
      opacity={disabled ? 0.5 : 1}
    >
      <Text {...CHIP} fontSize={9} lineHeight="9px" color={palette.sendOn}>
        {label}
      </Text>
    </View>
  )
}

/** A switch on one row: whether a model shows in the picker, whether a provider is used. */
export function Toggle({
  label,
  checked,
  onToggle,
  disabled,
}: {
  label: string
  checked: boolean
  onToggle: () => void
  disabled: boolean
}) {
  return (
    <View
      {...switchable(
        () => {
          if (!disabled) onToggle()
        },
        label,
        checked,
      )}
      aria-disabled={disabled}
      opacity={disabled ? 0.55 : 1}
      flexDirection="row"
      alignItems="center"
      gap={6}
      paddingVertical={4}
      paddingHorizontal={7}
      borderWidth={1}
      borderColor={checked ? palette.accentLine : palette.line2}
      borderRadius={5}
      backgroundColor={checked ? palette.accentSoft : palette.card}
    >
      <Text {...CHIP} color={checked ? palette.accentDark : palette.faint}>
        {checked ? "on" : "off"}
      </Text>
    </View>
  )
}

/** A small state word on the right of a row: "Update available", "Added", "Error". */
export function Pill({ label, tone = "plain" }: { label: string; tone?: "plain" | "accent" | "error" }) {
  const accent = tone === "accent"
  return (
    <View
      borderWidth={1}
      borderColor={accent ? palette.accentLine : tone === "error" ? palette.tra : palette.line2}
      borderRadius={99}
      paddingVertical={2}
      paddingHorizontal={6}
      backgroundColor={accent ? palette.accentSoft : "transparent"}
    >
      <Text {...CHIP} fontSize={8.5} color={accent ? palette.accentDark : tone === "error" ? palette.tra : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/**
 * A provider's mark: a neutral glyph, the name's first letter. The app draws no company's logo and
 * no colour of its own, so every provider reads the same and only the letter tells them apart.
 */
export function ProviderMark({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <View
      width={size}
      height={size}
      flexShrink={0}
      alignItems="center"
      justifyContent="center"
      borderWidth={1}
      borderColor={palette.line2}
      borderRadius={size / 3}
      backgroundColor={palette.card}
    >
      <Text fontFamily="mono" fontSize={size / 2} lineHeight={`${size / 2}px`} fontWeight="600" color={palette.muted}>
        {(name.trim()[0] ?? "?").toUpperCase()}
      </Text>
    </View>
  )
}

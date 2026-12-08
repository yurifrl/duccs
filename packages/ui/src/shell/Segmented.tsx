import { Text, View } from "tamagui"

import { palette } from "../theme"
import { pressable } from "./pressable"

/**
 * A strip of small mono options where exactly one is on: the view a prompt is
 * read in, the tier a catalog is narrowed to. The border is drawn once around
 * the strip, so the options read as one control.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  optionLabel = (option) => option,
}: {
  label: string
  options: readonly T[]
  value: T
  onChange: (next: T) => void
  /** What a screen reader hears for one option; the option word itself by default. */
  optionLabel?: (option: T) => string
}) {
  return (
    <View role="tablist" aria-label={label} flexDirection="row" borderWidth={1} borderColor={palette.line2} borderRadius={7} overflow="hidden">
      {options.map((option) => (
        <View
          key={option}
          paddingVertical={4}
          paddingHorizontal={9}
          backgroundColor={value === option ? palette.card : "transparent"}
          {...pressable(() => onChange(option), optionLabel(option), value === option)}
        >
          <Text fontFamily="mono" fontSize={9} lineHeight="12px" fontWeight="600" letterSpacing={0.5} textTransform="uppercase" color={value === option ? palette.ink : palette.faint}>
            {option}
          </Text>
        </View>
      ))}
    </View>
  )
}

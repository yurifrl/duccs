import { Text, View } from "tamagui"

import { palette } from "../theme"
import { TINT_COLORS, type Tint } from "./Avatar"

/** How many ducks the line names before it counts the rest. */
const NAMED = 2

/**
 * Who is thinking, in one sentence however many they are: one duck by name, two or three by
 * name, and past that the first two and a count, so the line stays one line.
 */
export function thinkingText(names: readonly string[]): string {
  const [first, second, third] = names
  if (first === undefined) return ""
  if (second === undefined) return `${first} is thinking…`
  if (third === undefined) return `${first} and ${second} are thinking…`
  if (names.length === 3) return `${first}, ${second} and ${third} are thinking…`
  return `${first}, ${second} and ${names.length - NAMED} others are thinking…`
}

/**
 * The line in the composer's `status` slot that says which ducks have read the message and not answered yet.
 * It keeps its height when nobody is thinking, so the composer does not move as ducks come and go;
 * a duck that then stays silent simply leaves the line.
 */
export function ThinkingLine({ ducks }: { ducks: readonly { name: string; tint: Tint }[] }) {
  return (
    <View
      flexDirection="row"
      alignItems="center"
      gap={7}
      minHeight={18}
      marginBottom={6}
      paddingHorizontal={2}
      role="status"
      aria-live="polite"
    >
      {ducks.length === 0 ? null : (
        <>
          <View flexDirection="row" alignItems="center" gap={3} aria-hidden>
            {ducks.slice(0, NAMED + 1).map((duck, index) => (
              <View
                key={`${duck.name}-${index}`}
                width={6}
                height={6}
                borderRadius={3}
                backgroundColor={TINT_COLORS[duck.tint].color}
              />
            ))}
          </View>
          <Text fontFamily="sans" fontSize={12} lineHeight="18px" color={palette.muted}>
            {thinkingText(ducks.map((duck) => duck.name))}
          </Text>
        </>
      )}
    </View>
  )
}

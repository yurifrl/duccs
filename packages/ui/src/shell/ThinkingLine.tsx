import { thinkingText } from "@duck/client/composer"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"

export { thinkingText }

/**
 * The line in the composer's `status` slot that says which ducks have read the message and not answered yet:
 * every one of them by its avatar, and by name as far as one sentence goes.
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
            {ducks.map((duck, index) => (
              <Avatar key={`${duck.name}-${index}`} name={duck.name} tint={duck.tint} size="bub" />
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

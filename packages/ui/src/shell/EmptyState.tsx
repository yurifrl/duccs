import { Text, View } from "tamagui"

import { palette } from "../theme"

/**
 * What a panel shows before it has anything to show: a name, one line of
 * plain speech, and the reason it is empty. No fake content, no spinner.
 */
export function EmptyState({
  kicker,
  line,
  note,
}: {
  kicker: string
  line: string
  note?: string
}) {
  return (
    <View
      alignItems="center"
      justifyContent="center"
      paddingVertical={60}
      paddingHorizontal={24}
      gap={10}
    >
      <Text
        fontFamily="mono"
        fontSize={9.5}
        lineHeight="12.35px"
        fontWeight="600"
        letterSpacing={1.33}
        textTransform="uppercase"
        color={palette.faint}
      >
        {kicker}
      </Text>
      <Text
        fontFamily="sans"
        fontSize={20}
        lineHeight="26px"
        fontWeight="700"
        letterSpacing={-0.2}
        color={palette.slate}
        textAlign="center"
        maxWidth={420}
      >
        {line}
      </Text>
      {note ? (
        <Text
          fontFamily="mono"
          fontSize={9.5}
          lineHeight="14px"
          letterSpacing={0.29}
          color={palette.faint}
          textAlign="center"
          maxWidth={420}
        >
          {note}
        </Text>
      ) : null}
    </View>
  )
}

import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"

/** The room's name over its crumb line: the section, then the project (§4, §6). */
export function RoomHeader({
  name,
  project,
  action,
}: {
  name: string
  project?: string
  /** The channel's own control, drawn at the header's far end (§6). */
  action?: ReactNode
}) {
  return (
    <View
      flexDirection="row"
      alignItems="flex-start"
      justifyContent="space-between"
      gap={18}
      maxWidth={940}
      width="100%"
    >
      <View minWidth={0}>
        <Text
          fontFamily="mono"
          fontSize={9.5}
          lineHeight="12.4px"
          fontWeight="500"
          letterSpacing={1.14}
          textTransform="uppercase"
          color={palette.faint}
          marginBottom={5}
        >
          channel · {""}
          <Text fontFamily="mono" fontWeight="500" letterSpacing={1.14} color={palette.muted}>
            {project ?? "local"}
          </Text>
        </Text>
        <Text
          role="heading"
          aria-level={1}
          display="flex"
          flexDirection="row"
          alignItems="baseline"
          fontFamily="sans"
          fontSize={27}
          lineHeight="29.7px"
          fontWeight="700"
          letterSpacing={-0.27}
          color={palette.ink}
        >
          <Text
            fontFamily="sans"
            fontSize={27}
            lineHeight="29.7px"
            fontWeight="700"
            letterSpacing={-0.27}
            color={palette.faint}
            marginRight={1}
          >
            #
          </Text>
          {name}
        </Text>
      </View>
      {action === undefined ? null : action}
    </View>
  )
}

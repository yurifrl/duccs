import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Block } from "./common"
import type { WarningProps } from "./types"

const LOOK = {
  info: { badge: palette.infoBg, mark: palette.infoFg, border: palette.infoLine, background: palette.infoBg, text: palette.infoFg },
  warn: { badge: palette.warnBg, mark: palette.warnFg, border: palette.warnLine, background: palette.warnBg, text: palette.warnFg },
  danger: { badge: palette.delBg, mark: palette.delFg, border: palette.delFg, background: palette.delBg, text: palette.delFg },
} as const

/** A warning: one badge, a bold lead and the reason, nothing else. */
export function WarningBlock({ level, title, text }: WarningProps) {
  const look = LOOK[level]
  return (
    <Block kind={level === "warn" ? "warning" : level}>
      <View
        flexDirection="row"
        gap={10}
        borderWidth={1}
        borderColor={look.border}
        backgroundColor={look.background}
        borderRadius={9}
        paddingHorizontal={12}
        paddingVertical={11}
      >
        <View
          width={16}
          height={16}
          borderRadius={8}
          alignItems="center"
          justifyContent="center"
          backgroundColor={look.badge}
        >
          <Text fontFamily="mono" fontSize={9} fontWeight="700" color={look.mark}>
            {level === "info" ? "i" : "!"}
          </Text>
        </View>
        <View flex={1}>
          {title ? (
            <Text fontFamily="sans" fontSize={12} fontWeight="600" color={look.text}>
              {title}
            </Text>
          ) : null}
          <Text
            marginTop={title ? 2 : 0}
            fontFamily="sans"
            fontSize={12}
            lineHeight="18.6px"
            color={look.text}
          >
            {text}
          </Text>
        </View>
      </View>
    </Block>
  )
}

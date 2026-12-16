import { Fragment } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { pressable } from "./pressable"

/**
 * One tab the strip draws: the chat, always first, and every tab the room's own
 * tab documents name (§6). A tab's id is the document's id, so a re-render after
 * a patch keeps the strip stable.
 */
export type RoomTab = {
  id: string
  label: string
  /** Set on a tab a duck owns. The channel's own tabs come first, and a rule parts the two (§6). */
  ducks?: boolean
}

/** What a tab's badge, dot and pin say (§1, §4, §6). */
export type TabStatus = {
  /** A plain count: chat messages, watched files. */
  count?: number
  /** A surface version, drawn as `v3`. */
  version?: number
  /** New output since the tab was last opened. */
  dot?: boolean
  /** The duck that owns the tab, drawn as a bubble beside the label. */
  owner?: { name: string; tint: Tint; about: string }
}

/** The tab strip under the room name; the border is the strip's, not the tab's. */
export function TabStrip({
  tabs,
  tab,
  onTab,
  status,
  onClearDot,
}: {
  tabs: readonly RoomTab[]
  tab: string
  onTab: (next: string) => void
  status?: Readonly<Record<string, TabStatus>>
  /** Opening a tab clears its unread dot, even when it was already the tab shown. */
  onClearDot: (tabId: string) => void
}) {
  return (
    <View
      role="group"
      aria-label="room views"
      flexDirection="row"
      alignItems="center"
      gap={22}
      marginTop={20}
      borderBottomWidth={1}
      borderColor={palette.line}
      maxWidth={940}
      width="100%"
    >
      {tabs.map((item, index) => {
        const on = item.id === tab
        const state = status?.[item.id]
        // The rule stands before the first duck's tab, when the channel's own tabs come before it.
        const parts = item.ducks === true && index > 0 && tabs[index - 1]?.ducks !== true
        return (
          <Fragment key={item.id}>
          {parts ? (
            <View
              aria-hidden
              width={1}
              height={14}
              marginHorizontal={-8}
              marginBottom={8}
              backgroundColor={palette.line2}
            />
          ) : null}
          <View
            {...pressable(() => {
              onTab(item.id)
              if (state?.dot === true) onClearDot(item.id)
            }, `${item.label} tab`, on)}
            position="relative"
            flexDirection="row"
            alignItems="center"
            gap={8}
            paddingTop={2}
            paddingBottom={10}
            paddingLeft={2}
            paddingRight={state?.owner === undefined ? 2 : 10}
          >
            <Text
              fontFamily="mono"
              fontSize={10.5}
              lineHeight="10.5px"
              fontWeight="600"
              letterSpacing={1.37}
              textTransform="uppercase"
              color={{ default: on ? palette.ink : palette.faint, hover: palette.muted }}
            >
              {item.label}
            </Text>
            {state?.dot ? (
              <View
                width={6}
                height={6}
                borderRadius={3}
                backgroundColor={palette.accent}
                boxShadow={`0 0 0 2px ${palette.paper}`}
                aria-label="new output — open to clear the dot"
              />
            ) : null}
            {state?.count === undefined ? null : (
              <Text
                fontFamily="mono"
                fontSize={9}
                lineHeight="9px"
                fontWeight="500"
                color={palette.faint}
                backgroundColor={palette.card}
                borderRadius={4}
                paddingVertical={2}
                paddingHorizontal={5}
              >
                {state.count}
              </Text>
            )}
            {state?.version === undefined ? null : (
              <Text
                marginLeft={-2}
                fontFamily="mono"
                fontSize={8.5}
                lineHeight="8.5px"
                fontWeight="600"
                letterSpacing={0.17}
                color={palette.accentDark}
                backgroundColor={palette.accentSoft}
                borderWidth={1}
                borderColor={palette.accentLine}
                borderRadius={4}
                paddingVertical={2}
                paddingHorizontal={4}
              >
                v{state.version}
              </Text>
            )}
            {state?.owner === undefined ? null : (
              <View position="absolute" top={-7} right={-7} aria-label={state.owner.about}>
                <Avatar name={state.owner.name} tint={state.owner.tint} size="bub" />
              </View>
            )}
          </View>
          </Fragment>
        )
      })}
    </View>
  )
}

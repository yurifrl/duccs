import { Text, View } from "tamagui"

import { palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { pressable } from "./pressable"

/** The five tabs a room carries (§6): chat, canvas, files, explain, page. */
export const ROOM_TABS = ["chat", "canvas", "files", "explain", "page"] as const
export type RoomTab = (typeof ROOM_TABS)[number]

const LABELS: Record<RoomTab, string> = {
  chat: "chat",
  canvas: "canvas",
  files: "files",
  explain: "explain",
  page: "page",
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
  tab,
  onTab,
  status,
}: {
  tab: RoomTab
  onTab: (next: RoomTab) => void
  status?: Partial<Record<RoomTab, TabStatus>>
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
      {ROOM_TABS.map((item) => {
        const on = item === tab
        const state = status?.[item]
        return (
          <View
            key={item}
            {...pressable(() => onTab(item), `${LABELS[item]} tab`, on)}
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
              {LABELS[item]}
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
                backgroundColor="rgba(0,0,0,0.045)"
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
                borderColor="#d3e3d7"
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
        )
      })}
    </View>
  )
}

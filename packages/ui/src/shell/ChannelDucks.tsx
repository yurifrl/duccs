import { useState } from "react"
import { Text, View } from "tamagui"

import { marks, palette } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { pressable } from "./pressable"

/** A duck as the channel's roster shows it. */
export type ChannelDuck = {
  id: string
  name: string
  title: string
  tint: Tint
  /** A system duck is in every channel and cannot be removed from one (§3). */
  system: boolean
}

/** How wide the roster's column is; the channel leaves this much room on its right. */
export const CHANNEL_DUCKS_WIDTH = 218

/** How each list of ducks lies: down the column, and across in the narrow strip. */
const LIST = {
  flexDirection: { default: "column", narrow: "row" },
  flexShrink: 0,
  gap: { default: 1, narrow: 6 },
} as const

/**
 * Who is in this channel (§3, §4): a column on the channel's right listing every duck it runs, each
 * removable, with one control that adds a duck from the ones you have. The system ducks are listed
 * apart, under "always here", with nothing to remove them by. This is the only place a
 * channel's ducks are managed, so what answers in a channel is always visible beside it.
 *
 * Narrow, there is no room for a column: it is one strip above the channel that scrolls sideways,
 * each duck shown by its mark and name.
 */
export function ChannelDucks({
  members,
  available,
  onAdd,
  onRemove,
  onOpen,
  pageTop,
}: {
  /** The page's own top padding, which the column covers so nothing shows above it as it sticks. */
  pageTop: number
  /** The ducks in the channel, in the order the channel lists them. */
  members: readonly ChannelDuck[]
  /** The ducks you have that are not in the channel. */
  available: readonly ChannelDuck[]
  onAdd: (duckId: string) => void
  onRemove: (duckId: string) => void
  /** Opens a duck's settings. */
  onOpen: (duckId: string) => void
}) {
  const [adding, setAdding] = useState(false)
  const yours = members.filter((duck) => !duck.system)
  const system = members.filter((duck) => duck.system)

  return (
    <View
      role="complementary"
      aria-label="ducks in this channel"
      width={{ default: CHANNEL_DUCKS_WIDTH, narrow: "100%" }}
      flexShrink={0}
      position={{ default: "sticky", narrow: "static" }}
      top={-pageTop}
      zIndex={2}
      backgroundColor={palette.paper}
      alignSelf="flex-start"
      order={{ default: 0, narrow: -1 }}
      flexDirection={{ default: "column", narrow: "row" }}
      alignItems={{ default: "stretch", narrow: "center" }}
      overflowX={{ default: "visible", narrow: "auto" }}
      borderLeftWidth={{ default: 1, narrow: 0 }}
      borderLeftColor={palette.line}
      borderBottomWidth={{ default: 0, narrow: 1 }}
      borderBottomColor={palette.line}
      paddingLeft={{ default: 16, narrow: 0 }}
      paddingTop={{ default: pageTop, narrow: 12 }}
      paddingBottom={{ default: 20, narrow: 10 }}
      gap={{ default: 8, narrow: 12 }}
    >
      <View flexDirection="row" alignItems="baseline" justifyContent="space-between" gap={6} flexShrink={0}>
        <Text {...marks.kicker} margin={0}>
          ducks here
        </Text>
        <Text fontFamily="mono" fontSize={9.5} lineHeight="12px" color={palette.faint}>
          {yours.length}
        </Text>
      </View>

      <View role="list" aria-label="ducks in this channel" {...LIST}>
        {yours.length === 0 ? (
          <Text fontSize={11} lineHeight="16px" color={palette.faint}>
            No duck is in this channel, so nothing will answer here.
          </Text>
        ) : (
          yours.map((duck) => (
            <Row
              key={duck.id}
              duck={duck}
              action="×"
              actionLabel={`remove ${duck.name} from this channel`}
              onAction={() => onRemove(duck.id)}
              onOpen={() => onOpen(duck.id)}
              openLabel={`open ${duck.name} settings`}
            />
          ))
        )}
      </View>

      <View
        alignSelf={{ default: "flex-start", narrow: "center" }}
        flexShrink={0}
        borderWidth={1}
        borderStyle="dashed"
        borderColor={adding ? palette.accent : palette.line2}
        borderRadius={7}
        paddingHorizontal={9}
        paddingVertical={4}
        {...pressable(() => setAdding((open) => !open), adding ? "close the list of ducks to add" : "add a duck to this channel", adding)}
      >
        <Text fontFamily="mono" fontSize={10} lineHeight="14px" fontWeight="600" color={adding ? palette.accent : palette.muted}>
          {adding ? "done" : "+ add duck"}
        </Text>
      </View>

      {system.length === 0 ? null : (
        <View
          flexDirection={{ default: "column", narrow: "row" }}
          alignItems={{ default: "stretch", narrow: "center" }}
          flexShrink={0}
          gap={{ default: 4, narrow: 8 }}
          marginTop={{ default: 10, narrow: 0 }}
        >
          <Text {...marks.kicker} margin={0} whiteSpace="nowrap">
            always here
          </Text>
          <View role="list" aria-label="system ducks in this channel" {...LIST}>
            {system.map((duck) => (
              <Row key={duck.id} duck={duck} onOpen={() => onOpen(duck.id)} openLabel={`open ${duck.name} settings`} />
            ))}
          </View>
        </View>
      )}

      {adding ? (
        <View role="list" aria-label="ducks you can add" {...LIST}>
          {available.length === 0 ? (
            <Text fontSize={11} lineHeight="16px" color={palette.faint}>
              Every duck you have is already here. Create or install more in the library.
            </Text>
          ) : (
            available.map((duck) => (
              <Row
                key={duck.id}
                duck={duck}
                action="add"
                actionLabel={`add ${duck.name} to this channel`}
                onAction={() => onAdd(duck.id)}
                onOpen={() => onAdd(duck.id)}
                openLabel={`add ${duck.name} to this channel`}
              />
            ))
          )}
        </View>
      ) : null}
    </View>
  )
}

/** One duck in the column: who it is, and the one thing that can be done with it there. */
function Row({
  duck,
  action,
  actionLabel,
  onAction,
  onOpen,
  openLabel,
}: {
  duck: ChannelDuck
  /** The one thing that can be done with the duck here; a system duck has none. */
  action?: string
  actionLabel?: string
  onAction?: () => void
  onOpen: () => void
  openLabel: string
}) {
  return (
    <View
      flexDirection="row"
      alignItems="center"
      gap={6}
      borderRadius={7}
      paddingVertical={4}
      paddingHorizontal={5}
      marginHorizontal={{ default: -5, narrow: 0 }}
      flexShrink={0}
      backgroundColor={{ default: "transparent", hover: palette.hoverRow }}
    >
      <View flexDirection="row" alignItems="center" gap={7} flexGrow={1} flexShrink={1} flexBasis={{ default: 0, narrow: "auto" }} minWidth={0} {...pressable(onOpen, openLabel)}>
        <Avatar name={duck.name} tint={duck.tint} size="sm" />
        <View flexGrow={1} flexShrink={1} flexBasis={{ default: 0, narrow: "auto" }} minWidth={0}>
          <Text display="block" fontSize={11.5} lineHeight="15px" fontWeight="600" color={palette.ink} whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
            {duck.name}
          </Text>
          <Text display={{ default: "block", narrow: "none" }} fontSize={10} lineHeight="13px" color={palette.faint} whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
            {duck.title}
          </Text>
        </View>
      </View>
      {action === undefined || onAction === undefined || actionLabel === undefined ? null : (
        <Text
          fontFamily="mono"
          fontSize={action.length === 1 ? 12 : 9.5}
          lineHeight="14px"
          fontWeight="600"
          color={{ default: action.length === 1 ? palette.faint : palette.accent, hover: palette.ink }}
          paddingHorizontal={3}
          {...pressable(onAction, actionLabel)}
        >
          {action}
        </Text>
      )}
    </View>
  )
}

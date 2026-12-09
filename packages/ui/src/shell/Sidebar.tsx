import { Text, View } from "tamagui"

import { palette, marks } from "../theme"
import type { Tint } from "./Avatar"
import { DuckRow } from "./DuckRow"
import { MARKET_LIST_KINDS, type MarketListKind } from "./market"
import { pressable } from "./pressable"
import type { RailSection } from "./Rail"

/** A room as the sidebar lists it: name, a preview of its last message, and the unread flag (§4, §6). */
export type SidebarRoom = {
  id: string
  name: string
  /** The last message's one line, or what the room is waiting for. */
  preview: string
  /** How many messages the room holds. */
  count: number
  unread: boolean
}

/** A duck as the library lists it: name, title, family tint, and whether it is switched on (§3). */
export type SidebarDuck = {
  id: string
  name: string
  title: string
  tint: Tint
  /** A system duck is part of the app: always on, in every channel (§3). */
  system: boolean
  /** Whether the duck joins a new channel by itself; a channel's own ducks are managed in the channel. */
  enabled: boolean
}

/** The small uppercase label that opens a sidebar panel; `marks.kicker` in the panel's sans. */
function PanelKicker({ children }: { children: string }) {
  return (
    <Text {...marks.kicker} margin={0} fontFamily="sans" fontWeight="700" color={palette.faint}>
      {children}
    </Text>
  )
}

/**
 * How every list in the sidebar lies: down the column, and across when the sidebar is a narrow
 * band, where it scrolls sideways so a long list still costs one row.
 */
const ACROSS = {
  flexDirection: { default: "column", narrow: "row" },
  overflowX: { default: "visible", narrow: "auto" },
  gap: { default: 2, narrow: 6 },
} as const

/** A note under a heading: explained in the column, dropped in the narrow band. */
const NOTE = { display: { default: "block", narrow: "none" } } as const

/** Fills the column under the brand; in the narrow band it is as tall as what it holds. */
const FILL = {
  flexGrow: 1,
  flexShrink: { default: 1, narrow: 0 },
  flexBasis: { default: 0, narrow: "auto" },
  minHeight: 0,
} as const

function Chats({
  rooms,
  activeRoomId,
  onOpenRoom,
  onCreateRoom,
}: {
  rooms: readonly SidebarRoom[]
  activeRoomId?: string
  onOpenRoom: (roomId: string) => void
  onCreateRoom: () => void
}) {
  return (
    <View marginTop={{ default: 18, narrow: 0 }}>
      <View
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        paddingHorizontal={8}
        marginBottom={8}
      >
        <PanelKicker>channels</PanelKicker>
        <View
          width={22}
          height={22}
          borderRadius={6}
          borderWidth={1}
          borderColor={palette.line2}
          backgroundColor={palette.card}
          alignItems="center"
          justifyContent="center"
          {...pressable(onCreateRoom, "create a channel")}
        >
          <Text fontFamily="mono" fontSize={13} lineHeight="15px" fontWeight="600" color={palette.faint}>
            +
          </Text>
        </View>
      </View>
      <View role="navigation" aria-label="channels" {...ACROSS}>
        {rooms.length === 0 ? (
          <Text fontFamily="mono" fontSize={10.5} color={palette.faint} paddingHorizontal={8}>
            no channels yet
          </Text>
        ) : (
          rooms.map((room) => {
            const on = room.id === activeRoomId
            return (
              <View
                key={room.id}
                width={{ default: "100%", narrow: 196 }}
                flexShrink={0}
                paddingVertical={8}
                paddingLeft={10}
                paddingRight={9}
                borderRadius={8}
                backgroundColor={{ default: on ? palette.card : "transparent", hover: palette.hoverRow }}
                {...pressable(() => onOpenRoom(room.id), `open ${room.name}${room.unread ? ", unread" : ""}`, on)}
              >
                <View flexDirection="row" alignItems="center" gap={6}>
                  <Text fontFamily="mono" fontSize={11} lineHeight="16px" color={palette.faint}>
                    #
                  </Text>
                  <Text fontSize={12.5} lineHeight="19.4px" fontWeight="600" letterSpacing={0.1} color={palette.ink}>
                    {room.name}
                  </Text>
                  {room.unread ? (
                    <View
                      width={5}
                      height={5}
                      borderRadius={2.5}
                      backgroundColor={palette.accent}
                      flexShrink={0}
                      aria-hidden
                    />
                  ) : null}
                  <Text
                    marginLeft="auto"
                    fontFamily="mono"
                    fontSize={9.5}
                    lineHeight="12px"
                    fontWeight="500"
                    color={palette.faint}
                    backgroundColor={palette.card}
                    borderRadius={5}
                    paddingHorizontal={5}
                    paddingVertical={1}
                  >
                    {room.count}
                  </Text>
                </View>
                <Text
                  display="block"
                  marginTop={3}
                  marginLeft={17}
                  fontSize={10.5}
          lineHeight="16.3px"
                  color={palette.faint}
                  whiteSpace="nowrap"
                  overflow="hidden"
                  textOverflow="ellipsis"
                >
                  {room.preview}
                </Text>
              </View>
            )
          })
        )}
      </View>
    </View>
  )
}

function Library({
  ducks,
  onOpenDuck,
  onCreateDuck,
  onToggleDuck,
}: {
  ducks: readonly SidebarDuck[]
  onOpenDuck: (duckId: string) => void
  onCreateDuck: () => void
  onToggleDuck: (duckId: string) => void
}) {
  return (
    <View flexDirection="column" {...FILL}>
      <View flexDirection="row" alignItems="center" justifyContent="space-between" gap={8} paddingHorizontal={8} paddingBottom={6}>
        <PanelKicker>ducks</PanelKicker>
        <View
          width={22}
          height={22}
          borderRadius={6}
          borderWidth={1}
          borderColor={palette.line2}
          backgroundColor={palette.card}
          alignItems="center"
          justifyContent="center"
          {...pressable(onCreateDuck, "create a duck")}
        >
          <Text fontFamily="mono" fontSize={13} lineHeight="13px" fontWeight="600" color={palette.muted}>
            +
          </Text>
        </View>
      </View>
      <Text {...NOTE} marginHorizontal={8} marginBottom={8} fontSize={10.5} lineHeight="15px" color={palette.faint}>
        Your ducks. A duck that is on joins each new channel; a channel's own ducks are added and removed in the channel. Open a row to edit it.
      </Text>
      <View role="list" aria-label="your ducks" {...ACROSS}>
        {ducks
          .filter((duck) => !duck.system)
          .map((duck) => (
            <DuckRow
              key={duck.id}
              duck={duck}
              onPress={() => onOpenDuck(duck.id)}
              pressLabel={`open ${duck.name} settings`}
              toggle={{
                on: duck.enabled,
                label: duck.enabled
                  ? `${duck.name} is on: it joins new channels. Switch it off`
                  : `${duck.name} is off: it does not join new channels. Switch it on`,
                onToggle: () => onToggleDuck(duck.id),
              }}
            />
          ))}
      </View>
      {ducks.some((duck) => duck.system) ? (
        <>
          <View paddingHorizontal={8} paddingTop={{ default: 18, narrow: 10 }} paddingBottom={6}>
            <PanelKicker>system</PanelKicker>
          </View>
          <Text {...NOTE} marginHorizontal={8} marginBottom={8} fontSize={10.5} lineHeight="15px" color={palette.faint}>
            Part of the app. Always on and in every channel.
          </Text>
          <View role="list" aria-label="system ducks" {...ACROSS}>
            {ducks
              .filter((duck) => duck.system)
              .map((duck) => (
                <DuckRow
                  key={duck.id}
                  duck={duck}
                  onPress={() => onOpenDuck(duck.id)}
                  pressLabel={`open ${duck.name} settings`}
                />
              ))}
          </View>
        </>
      ) : null}
    </View>
  )
}

function Market({
  kind,
  counts,
  onKind,
}: {
  kind: MarketListKind
  counts: Record<MarketListKind, number>
  onKind: (kind: MarketListKind) => void
}) {
  return (
    <View flexDirection="column" {...FILL}>
      <View paddingHorizontal={8} paddingBottom={6}>
        <PanelKicker>marketplace</PanelKicker>
      </View>
      <Text {...NOTE} marginHorizontal={8} fontSize={10.5} lineHeight="15px" color={palette.faint}>
        Ducks and skills publish from a marketplace source; entries install into this project.
      </Text>
      <View role="group" aria-label="what the marketplace lists" {...ACROSS} gap={{ default: 1, narrow: 6 }} marginTop={{ default: 16, narrow: 2 }}>
        {MARKET_LIST_KINDS.map((next) => {
          const on = next === kind
          const label = next === "duck" ? "ducks" : "skills"
          return (
            <View
              key={next}
              {...pressable(() => onKind(next), `list ${label}`, on)}
              flexDirection="row"
              alignItems="center"
              gap={8}
              minWidth={{ default: 0, narrow: 120 }}
              paddingVertical={5}
              paddingHorizontal={8}
              borderRadius={8}
              backgroundColor={{ default: on ? palette.card : "transparent", hover: on ? palette.card : palette.hoverRow }}
            >
              <View width={5} height={5} borderRadius={2.5} backgroundColor={on ? palette.accent : palette.faint} />
              <Text flex={1} fontFamily="mono" fontSize={10} lineHeight="14px" fontWeight="500" letterSpacing={0.6} color={on ? palette.ink : palette.muted}>
                {label}
              </Text>
              <Text fontFamily="mono" fontSize={9.5} lineHeight="13px" color={palette.faint}>
                {counts[next]}
              </Text>
            </View>
          )
        })}
      </View>
    </View>
  )
}

/** The sidebar: brand, the view the rail picked, then the local foot. */
export function Sidebar({
  section,
  rooms,
  ducks,
  activeRoomId,
  onOpenRoom,
  onCreateRoom,
  onOpenDuck,
  onCreateDuck,
  onToggleDuck,
  marketKind,
  marketCounts,
  onMarketKind,
}: {
  section: RailSection
  rooms: readonly SidebarRoom[]
  ducks: readonly SidebarDuck[]
  activeRoomId?: string
  onOpenRoom: (roomId: string) => void
  onCreateRoom: () => void
  onOpenDuck: (duckId: string) => void
  onCreateDuck: () => void
  onToggleDuck: (duckId: string) => void
  marketKind: MarketListKind
  marketCounts: Record<MarketListKind, number>
  onMarketKind: (kind: MarketListKind) => void
}) {
  return (
    <View
      role="complementary"
      aria-label="library"
      flexDirection="column"
      // Narrow, the column is a band under the rail holding only the section's list: the rail
      // already carries the mark and the connection light, and a section with no list has no band.
      display={{ default: "flex", narrow: section === "settings" ? "none" : "flex" }}
      borderRightWidth={{ default: 1, narrow: 0 }}
      borderBottomWidth={{ default: 0, narrow: 1 }}
      borderColor={palette.line}
      backgroundColor={palette.paper2}
      paddingTop={{ default: 18, narrow: 14 }}
      paddingBottom={14}
      paddingHorizontal={{ default: 14, narrow: 12 }}
      minHeight={{ default: "100vh", narrow: 0 }}
      width={{ default: 244, narrow: "100%" }}
      flexShrink={0}
    >
      <View display={{ default: "flex", narrow: "none" }} paddingHorizontal={8} paddingTop={2} paddingBottom={14}>
        <View flexDirection="row" alignItems="baseline" aria-label="duck">
          <Text fontFamily="sans" fontSize={27} lineHeight="27px" fontWeight="700" letterSpacing={-0.27} color={palette.ink}>
            duck
          </Text>
          <Text fontFamily="sans" fontSize={27} lineHeight="27px" fontWeight="700" color={palette.accent}>
            .
          </Text>
        </View>
      </View>

      <View flexDirection="column" {...FILL}>
        {section === "channels" ? (
          <Chats
            rooms={rooms}
            activeRoomId={activeRoomId}
            onOpenRoom={onOpenRoom}
            onCreateRoom={onCreateRoom}
          />
        ) : section === "library" ? (
          <Library ducks={ducks} onOpenDuck={onOpenDuck} onCreateDuck={onCreateDuck} onToggleDuck={onToggleDuck} />
        ) : section === "market" ? (
          <Market kind={marketKind} counts={marketCounts} onKind={onMarketKind} />
        ) : undefined}
        <View
          display={{ default: "flex", narrow: "none" }}
          flexDirection="row"
          alignItems="center"
          gap={7}
          marginTop="auto"
          paddingTop={14}
          paddingHorizontal={8}
          paddingBottom={2}
        >
          <View width={5} height={5} borderRadius={2.5} backgroundColor={palette.accent} boxShadow={`0 0 0 3px ${palette.accentSoft}`} />
          <Text fontFamily="mono" fontSize={9.5} lineHeight="13px" fontWeight="500" letterSpacing={0.38} color={palette.faint}>
            local
          </Text>
        </View>
      </View>
    </View>
  )
}

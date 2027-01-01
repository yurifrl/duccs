import { roomPhrase, type StorageMode } from "@duck/contracts"
import type { ReactNode } from "react"
import { Text, View } from "tamagui"

import { palette, marks } from "../theme"
import { Avatar, type Tint } from "./Avatar"
import { DuckActions, type DuckActionsProps } from "./DuckActions"
import { NAME, NOTE as PREVIEW } from "./page-parts"
import { DuckRow, libraryGroups, type LibraryDuck } from "./DuckRow"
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

/** A direct message as the sidebar lists it: a room named after its duck and drawn in its tint. */
export type SidebarDirect = SidebarRoom & { tint: Tint }

/** A duck as the library lists it: name, title, family tint, and whether it is switched on (§3). */
export type SidebarDuck = LibraryDuck & {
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

/** A list lying down the column, where the sidebar has its full height: a column or a drawer. */
const DOWN = { flexDirection: "column", overflowX: "visible", gap: 2 } as const

/** A note under a heading: explained in the column, dropped in the narrow band. */
const NOTE = { display: { default: "block", narrow: "none" } } as const

/** Fills the column under the brand; in the narrow band it is as tall as what it holds. */
const FILL = {
  flexGrow: 1,
  flexShrink: { default: 1, narrow: 0 },
  flexBasis: { default: 0, narrow: "auto" },
  minHeight: 0,
} as const

/** What a screen reader calls a direct message, since a channel can carry the same name. */
const directName = ({ name }: SidebarRoom) => roomPhrase("direct", name)

/** One list of rooms under its heading: the channels, or the direct messages. */
function RoomList<T extends SidebarRoom>({
  heading,
  empty,
  rooms,
  mark,
  indent,
  spokenName = (room) => room.name,
  action,
  activeRoomId,
  onOpenRoom,
  drawer,
}: {
  heading: string
  /** The note that stands in for the rows while there are none. */
  empty: string
  rooms: readonly T[]
  /** What leads a row, before the name. */
  mark: (room: T) => ReactNode
  /** Where the preview starts, so it lines up with the name after the mark. */
  indent: number
  spokenName?: (room: T) => string
  /** The + beside the heading; absent, the list has none. */
  action?: { label: string; run: () => void }
  activeRoomId?: string
  onOpenRoom: (roomId: string) => void
  drawer: boolean
}) {
  return (
    <View minWidth={0}>
      <View
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        paddingHorizontal={8}
        marginBottom={8}
      >
        <PanelKicker>{heading}</PanelKicker>
        {action && (
          <View
            width={22}
            height={22}
            borderRadius={6}
            borderWidth={1}
            borderColor={palette.line2}
            backgroundColor={palette.card}
            alignItems="center"
            justifyContent="center"
            {...pressable(action.run, action.label)}
          >
            <Text fontFamily="sans" fontSize={13} lineHeight="15px" fontWeight="600" color={palette.faint}>
              +
            </Text>
          </View>
        )}
      </View>
      <View role="navigation" aria-label={heading} {...(drawer ? DOWN : ACROSS)}>
        {rooms.length === 0 ? (
          <Text fontFamily="sans" fontSize={11} color={palette.faint} paddingHorizontal={8}>
            {empty}
          </Text>
        ) : (
          rooms.map((room) => {
            const on = room.id === activeRoomId
            return (
              <View
                key={room.id}
                width={drawer ? "100%" : { default: "100%", narrow: 252 }}
                flexShrink={0}
                paddingVertical={8}
                paddingLeft={10}
                paddingRight={9}
                borderRadius={8}
                backgroundColor={{
                  default: on ? palette.accentSoft : "transparent",
                  hover: palette.hoverRow,
                }}
                {...pressable(
                  () => onOpenRoom(room.id),
                  `open ${spokenName(room)}${room.unread ? ", unread" : ""}`,
                  on,
                )}
              >
                <View flexDirection="row" alignItems="center" gap={4}>
                  {mark(room)}
                  <Text {...NAME} flexShrink={1} numberOfLines={1}>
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
                    fontFamily="sans"
                    fontSize={11}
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
                  marginLeft={indent}
                  {...PREVIEW}
                  fontSize={12}
                  lineHeight="17px"
                  numberOfLines={2}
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

/** One room of the collapsed strip, told by its mark alone. */
function StripRoom({
  room,
  spokenName,
  active,
  onOpen,
  children,
}: {
  room: SidebarRoom
  spokenName: string
  active: boolean
  onOpen: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={room.name}
      aria-label={`Go to ${spokenName}${room.unread ? ", unread" : ""}`}
      aria-current={active ? "page" : undefined}
      onClick={onOpen}
    >
      {children}
    </button>
  )
}

function Library({
  ducks,
  onOpenDuck,
  onCreateDuck,
  onImportDuck,
  onToggleDuck,
}: DuckActionsProps & {
  ducks: readonly SidebarDuck[]
  onOpenDuck: (duckId: string) => void
  onToggleDuck: (duckId: string) => void
}) {
  const { builtIn, personal } = libraryGroups(ducks)

  const row = (duck: SidebarDuck) => (
    <DuckRow
      key={duck.id}
      duck={duck}
      onPress={() => onOpenDuck(duck.id)}
      pressLabel={`open ${duck.name} settings`}
      toggle={duck.bundled ? undefined : {
        on: duck.enabled,
        label: duck.enabled
          ? `${duck.name} is on: it joins new channels. Switch it off`
          : `${duck.name} is off: it does not join new channels. Switch it on`,
        onToggle: () => onToggleDuck(duck.id),
      }}
    />
  )

  return (
    <View flexDirection="column" {...FILL}>
      <DuckActions onCreateDuck={onCreateDuck} onImportDuck={onImportDuck} />
      <View {...ACROSS} gap={12}>
        {builtIn.length > 0 && (
          <View gap={4}>
            <View paddingHorizontal={8}><PanelKicker>Built-in</PanelKicker></View>
            <View role="list" aria-label="built-in ducks" {...ACROSS}>
              {builtIn.map(row)}
            </View>
          </View>
        )}
        <View gap={4}>
          <View paddingHorizontal={8}><PanelKicker>My ducks</PanelKicker></View>
          <View role="list" aria-label="your ducks" {...ACROSS}>
            {personal.map(row)}
          </View>
          <Text {...PREVIEW} {...NOTE} marginHorizontal={8}>
            {personal.length
              ? "Switch a duck on to include it in new channels."
              : "Create a duck, import JSON or YAML, or customize a built-in duck."}
          </Text>
        </View>
      </View>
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
      <Text {...NOTE} marginHorizontal={8} fontSize={11} lineHeight="15px" color={palette.faint}>
        Ducks and skills publish from a marketplace source; entries install into this project.
      </Text>
      <View
        role="group"
        aria-label="what the marketplace lists"
        {...ACROSS}
        gap={{ default: 1, narrow: 6 }}
        marginTop={{ default: 16, narrow: 2 }}
      >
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
              backgroundColor={{
                default: on ? palette.card : "transparent",
                hover: on ? palette.card : palette.hoverRow,
              }}
            >
              <View
                width={5}
                height={5}
                borderRadius={2.5}
                backgroundColor={on ? palette.accent : palette.faint}
              />
              <Text
                flex={1}
                fontFamily="sans"
                fontSize={10}
                lineHeight="14px"
                fontWeight="500"
                letterSpacing={0.6}
                color={on ? palette.ink : palette.muted}
              >
                {label}
              </Text>
              <Text fontFamily="sans" fontSize={11} lineHeight="13px" color={palette.faint}>
                {counts[next]}
              </Text>
            </View>
          )
        })}
      </View>
    </View>
  )
}

/** The sidebar: brand, the view the rail picked, then the storage mode. */
export function Sidebar({
  collapsed = false,
  drawer = false,
  storageMode = "local",
  section,
  channels,
  directs,
  ducks,
  activeRoomId,
  onOpenRoom,
  onCreateRoom,
  onCreateDirect,
  onOpenDuck,
  onCreateDuck,
  onImportDuck,
  onToggleDuck,
  marketKind,
  marketCounts,
  onMarketKind,
}: DuckActionsProps & {
  collapsed?: boolean
  /** The sidebar fills a drawer: it keeps its column shape however narrow the screen is. */
  drawer?: boolean
  storageMode?: StorageMode
  section: RailSection
  channels: readonly SidebarRoom[]
  directs: readonly SidebarDirect[]
  ducks: readonly SidebarDuck[]
  activeRoomId?: string
  onOpenRoom: (roomId: string) => void
  onCreateRoom: () => void
  /** Starts a direct message from its list; absent, the list has no + of its own. */
  onCreateDirect?: () => void
  onOpenDuck: (duckId: string) => void
  onToggleDuck: (duckId: string) => void
  marketKind: MarketListKind
  marketCounts: Record<MarketListKind, number>
  onMarketKind: (kind: MarketListKind) => void
}) {
  return (
    <>
      {collapsed && section === "channels" && (
        <div className="collapsed-channels">
          <nav aria-label="channels">
            {channels.map((room) => (
              <StripRoom key={room.id} room={room} spokenName={room.name} active={room.id === activeRoomId}
                onOpen={() => onOpenRoom(room.id)}>
                {Array.from(room.name)[0]?.toUpperCase() ?? "#"}
              </StripRoom>
            ))}
            <button type="button" title="New chat" aria-label="New chat" onClick={onCreateRoom}>+</button>
          </nav>
          <nav aria-label="direct messages">
            {directs.map((room) => (
              <StripRoom key={room.id} room={room} spokenName={directName(room)} active={room.id === activeRoomId}
                onOpen={() => onOpenRoom(room.id)}>
                <Avatar size="bub" tint={room.tint} name={room.name} />
              </StripRoom>
            ))}
            {onCreateDirect && (
              <button type="button" title="New direct message" aria-label="New direct message" onClick={onCreateDirect}>
                +
              </button>
            )}
          </nav>
        </div>
      )}
    <View
      id="channel-library"
      className="section-sidebar"
      role="complementary"
      aria-label="library"
      flexDirection="column"
      // Narrow, the column is a band under the rail holding only the section's list: the rail
      // already carries the connection light, and a section with no list has no band.
      display={collapsed ? "none" : { default: "flex", narrow: section === "settings" ? "none" : "flex" }}
      borderRightWidth={drawer ? 0 : { default: 1, narrow: 0 }}
      borderBottomWidth={drawer ? 0 : { default: 0, narrow: 1 }}
      borderColor={palette.line}
      backgroundColor={palette.paper2}
      paddingTop={12}
      paddingBottom={14}
      paddingHorizontal={{ default: 9, narrow: 12 }}
      minHeight={0}
      height={drawer ? "auto" : { default: "100%", narrow: "auto" }}
      overflowY="auto"
      width={drawer ? "100%" : { default: 236, narrow: "100%" }}
      flexGrow={drawer ? 1 : 0}
      flexShrink={drawer ? 1 : 0}
    >
      <View flexDirection="column" {...FILL}>
        {section === "channels" ? (
          <View gap={18} minWidth={0}>
            <RoomList
              heading="channels"
              empty="no channels yet"
              rooms={channels}
              mark={() => (
                <Text fontFamily="sans" fontSize={14} lineHeight="18px" color={palette.faint}>
                  #
                </Text>
              )}
              indent={16}
              action={{ label: "create a channel", run: onCreateRoom }}
              activeRoomId={activeRoomId}
              onOpenRoom={onOpenRoom}
              drawer={drawer}
            />
            <RoomList
              heading="direct messages"
              empty="none yet: open a duck and press Message"
              rooms={directs}
              mark={(room) => <Avatar size="bub" tint={room.tint} name={room.name} />}
              indent={22}
              spokenName={directName}
              action={onCreateDirect && { label: "start a direct message", run: onCreateDirect }}
              activeRoomId={activeRoomId}
              onOpenRoom={onOpenRoom}
              drawer={drawer}
            />
          </View>
        ) : section === "library" ? (
          <Library
            ducks={ducks}
            onOpenDuck={onOpenDuck}
            onCreateDuck={onCreateDuck}
            onImportDuck={onImportDuck}
            onToggleDuck={onToggleDuck}
          />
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
          <View
            width={5}
            height={5}
            borderRadius={2.5}
            backgroundColor={palette.accent}
            boxShadow={`0 0 0 3px ${palette.accentSoft}`}
          />
          <Text
            fontFamily="sans"
            fontSize={11}
            lineHeight="13px"
            fontWeight="500"
            letterSpacing={0.38}
            color={palette.faint}
          >
            {storageMode === "production" ? "Production · PostgreSQL" : "Local workspace · SQLite"}
          </Text>
        </View>
      </View>
    </View>
    </>
  )
}

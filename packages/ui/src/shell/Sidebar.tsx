import { useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette, marks } from "../theme"
import { Avatar, type Tint } from "./Avatar"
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

function Kicker({ children }: { children: string }) {
  return (
    <Text {...marks.kicker} margin={0}>
      {children}
    </Text>
  )
}

function Chats({
  rooms,
  activeRoomId,
  onOpenRoom,
  onCreateRoom,
}: {
  rooms: readonly SidebarRoom[]
  activeRoomId?: string
  onOpenRoom: (roomId: string) => void
  onCreateRoom: (name: string) => void
}) {
  const [draft, setDraft] = useState<string>()

  function create() {
    const name = draft?.trim() ?? ""
    if (name.length === 0) return
    onCreateRoom(name)
    setDraft(undefined)
  }

  return (
    <View marginTop={18}>
      <View
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        paddingHorizontal={8}
        marginBottom={8}
      >
        <Kicker>channels</Kicker>
        <View
          width={22}
          height={22}
          borderRadius={6}
          borderWidth={1}
          borderColor={palette.line2}
          backgroundColor={palette.card}
          alignItems="center"
          justifyContent="center"
          {...pressable(
            () => setDraft(draft === undefined ? "" : undefined),
            draft === undefined ? "create a channel" : "cancel the new channel",
            draft !== undefined,
          )}
        >
          <Text fontFamily="mono" fontSize={13} lineHeight="15px" fontWeight="600" color={palette.faint}>
            +
          </Text>
        </View>
      </View>
      {draft === undefined ? null : (
        <View flexDirection="row" alignItems="center" gap={5} paddingHorizontal={8} paddingBottom={7}>
          <TextArea
            aria-label="new channel name"
            value={draft}
            onChangeText={setDraft}
            placeholder="channel name"
            rows={1}
            flex={1}
            minHeight={24}
            fontFamily="sans"
            fontSize={11.5}
            lineHeight="17px"
            paddingVertical={3}
            paddingHorizontal={7}
            backgroundColor="#fff"
            borderWidth={1}
            borderColor={palette.line2}
            borderRadius={6}
            color={palette.ink}
            onKeyDown={(event: { key: string; shiftKey: boolean; preventDefault: () => void }) => {
              if (event.key !== "Enter" || event.shiftKey) return
              event.preventDefault()
              create()
            }}
          />
          <View
            paddingVertical={4}
            paddingHorizontal={7}
            borderRadius={6}
            backgroundColor={palette.accent}
            {...pressable(create, "create the channel")}
          >
            <Text
              fontFamily="mono"
              fontSize={8.5}
              lineHeight="8.5px"
              fontWeight="600"
              letterSpacing={0.5}
              textTransform="uppercase"
              color="#f7f4ea"
            >
              create
            </Text>
          </View>
        </View>
      )}
      <View role="navigation" aria-label="channels" gap={2}>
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
                width="100%"
                paddingVertical={8}
                paddingLeft={10}
                paddingRight={9}
                borderRadius={9}
                borderWidth={1}
                backgroundColor={{ default: on ? palette.card : "transparent", hover: palette.hoverRow }}
                borderColor={on ? palette.line : "transparent"}
                boxShadow={on ? `0 1px 0 rgba(33,29,22,0.03)` : undefined}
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
                    backgroundColor="rgba(0,0,0,0.04)"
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

function DuckRow({
  duck,
  onOpen,
  onToggle,
}: {
  duck: SidebarDuck
  onOpen: (duckId: string) => void
  /** Left out for a system duck, which has no switch: it is always on. */
  onToggle?: (duckId: string) => void
}) {
  return (
    <View
      role="listitem"
      flexDirection="row"
      alignItems="center"
      gap={8}
      paddingVertical={5}
      paddingHorizontal={8}
      borderRadius={8}
      backgroundColor={{ default: "transparent", hover: palette.hoverRow }}
    >
      <View
        flexDirection="row"
        alignItems="center"
        gap={8}
        flex={1}
        minWidth={0}
        {...pressable(() => onOpen(duck.id), `open ${duck.name} settings`)}
      >
        <Avatar name={duck.name} tint={duck.tint} />
        <View minWidth={0}>
          <Text display="block" fontSize={11.5} lineHeight="15px" fontWeight="600" color={palette.ink}>
            {duck.name}
          </Text>
          <Text
            display="block"
            fontSize={10}
            lineHeight="14px"
            color={palette.faint}
            whiteSpace="nowrap"
            overflow="hidden"
            textOverflow="ellipsis"
          >
            {duck.title}
          </Text>
        </View>
      </View>
      {onToggle === undefined ? null : (
        <View
          width={26}
          height={15}
          borderRadius={8}
          borderWidth={1}
          borderColor={duck.enabled ? palette.accent : palette.line2}
          backgroundColor={duck.enabled ? palette.accentSoft : palette.card}
          justifyContent="center"
          alignItems={duck.enabled ? "flex-end" : "flex-start"}
          paddingHorizontal={2}
          {...pressable(
            () => onToggle(duck.id),
            duck.enabled
              ? `${duck.name} is on: it joins new channels. Switch it off`
              : `${duck.name} is off: it does not join new channels. Switch it on`,
            duck.enabled,
          )}
        >
          <View width={9} height={9} borderRadius={5} backgroundColor={duck.enabled ? palette.accent : palette.faint} />
        </View>
      )}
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
    <View flexDirection="column" flex={1} minHeight={0}>
      <View flexDirection="row" alignItems="center" justifyContent="space-between" gap={8} paddingHorizontal={8} paddingBottom={6}>
        <Kicker>ducks</Kicker>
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
      <Text marginHorizontal={8} marginBottom={8} fontSize={10.5} lineHeight="15px" color={palette.faint}>
        Your ducks. A duck that is on joins each new channel; a channel's own ducks are added and removed in the channel. Open a row to edit it.
      </Text>
      <View role="list" aria-label="your ducks" gap={2}>
        {ducks
          .filter((duck) => !duck.system)
          .map((duck) => (
            <DuckRow key={duck.id} duck={duck} onOpen={onOpenDuck} onToggle={onToggleDuck} />
          ))}
      </View>
      {ducks.some((duck) => duck.system) ? (
        <>
          <View paddingHorizontal={8} paddingTop={18} paddingBottom={6}>
            <Kicker>system</Kicker>
          </View>
          <Text marginHorizontal={8} marginBottom={8} fontSize={10.5} lineHeight="15px" color={palette.faint}>
            Part of the app. Always on and in every channel.
          </Text>
          <View role="list" aria-label="system ducks" gap={2}>
            {ducks
              .filter((duck) => duck.system)
              .map((duck) => (
                <DuckRow key={duck.id} duck={duck} onOpen={onOpenDuck} />
              ))}
          </View>
        </>
      ) : null}
    </View>
  )
}

function Market() {
  return (
    <View flexDirection="column" flex={1} minHeight={0}>
      <View paddingHorizontal={8} paddingBottom={6}>
        <Kicker>marketplace</Kicker>
      </View>
      <Text marginHorizontal={8} fontSize={10.5} lineHeight="15px" color={palette.faint}>
        Ducks and skills publish from a marketplace source; entries install into this project.
      </Text>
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
}: {
  section: RailSection
  rooms: readonly SidebarRoom[]
  ducks: readonly SidebarDuck[]
  activeRoomId?: string
  onOpenRoom: (roomId: string) => void
  onCreateRoom: (name: string) => void
  onOpenDuck: (duckId: string) => void
  onCreateDuck: () => void
  onToggleDuck: (duckId: string) => void
}) {
  return (
    <View
      role="complementary"
      aria-label="library"
      flexDirection="column"
      borderRightWidth={1}
      borderColor={palette.line}
      backgroundColor={palette.paper2}
      paddingTop={18}
      paddingBottom={14}
      paddingHorizontal={14}
      minHeight="100vh"
      width={244}
      flexShrink={0}
    >
      <View paddingHorizontal={8} paddingTop={2} paddingBottom={14}>
        <View flexDirection="row" alignItems="baseline" aria-label="duck">
          <Text fontFamily="serif" fontSize={27} lineHeight="27px" fontWeight="500" letterSpacing={-0.27} color={palette.ink}>
            duck
          </Text>
          <Text fontFamily="serif" fontSize={27} lineHeight="27px" fontWeight="500" color={palette.accent}>
            .
          </Text>
        </View>
        <Text marginTop={7} fontSize={11.5} lineHeight="16px" color={palette.faint}>
          pair-programming, kept in pages
        </Text>
      </View>

      <View flexDirection="column" flex={1} minHeight={0}>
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
          <Market />
        ) : undefined}
        <View
          flexDirection="row"
          alignItems="center"
          gap={7}
          marginTop="auto"
          paddingTop={14}
          paddingHorizontal={8}
          paddingBottom={2}
        >
          <View width={5} height={5} borderRadius={2.5} backgroundColor={palette.accent} boxShadow={`0 0 0 3px rgba(46,106,78,0.1)`} />
          <Text fontFamily="mono" fontSize={9.5} lineHeight="13px" fontWeight="500" letterSpacing={0.38} color={palette.faint}>
            local · .rubber-duck
          </Text>
        </View>
      </View>
    </View>
  )
}

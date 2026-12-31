import { useId, useRef, useState } from "react"
import { Text, View } from "tamagui"

import { palette } from "../theme"
import { DuckActions, type DuckActionsProps } from "./DuckActions"
import { DuckRow, type DuckRowItem } from "./DuckRow"
import { CloseButton, NAME, NOTE } from "./page-parts"

export type ChannelDuck = DuckRowItem

/** The roster uses the same duck rows as the library. Membership is edited in place. */
export function ChannelDucks({
  members,
  available,
  onAdd,
  onRemove,
  onOpen,
  onCreateDuck,
  onImportDuck,
}: DuckActionsProps & {
  members: readonly ChannelDuck[]
  available: readonly ChannelDuck[]
  onAdd: (duckId: string) => void
  onRemove: (duckId: string) => void
  onOpen: (duckId: string) => void
}) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [adding, setAdding] = useState(false)
  const rows = adding ? available : members
  return (
    <>
      <button
        type="button"
        className="members-toggle"
        popoverTarget={id}
        title="Channel ducks"
        aria-label={`Channel ducks (${members.length})`}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="7.5" cy="6.5" r="3" />
          <path d="M2 16c0-5.8 11-5.8 11 0M13 4a2.8 2.8 0 0 1 0 5.4M15 12c2 .4 3 1.8 3 4" />
        </svg>
        {members.length}
      </button>
      <div
        ref={panel}
        className="channel-members"
        id={id}
        popover="auto"
        onToggle={(e) => {
          if (!e.currentTarget.matches(":popover-open")) setAdding(false)
        }}
      >
        <View
          flexDirection="row"
          alignItems="center"
          justifyContent="space-between"
          paddingHorizontal={8}
          paddingVertical={6}
        >
          <Text {...NAME}>{adding ? "Add to channel" : "Channel ducks"}</Text>
          <button
            type="button"
            onClick={() => setAdding(!adding)}
            aria-label={adding ? "close the list of ducks to add" : "add a duck to this channel"}
          >
            {adding ? "Done" : "+ Add duck"}
          </button>
        </View>
        {adding && (
          <DuckActions
            onCreateDuck={onCreateDuck}
            onImportDuck={onImportDuck}
            onOpened={() => panel.current?.hidePopover()}
          />
        )}
        <View role="list" aria-label={adding ? "ducks you can add" : "ducks in this channel"} gap={3}>
          {rows.length === 0 && (
            <Text {...NOTE} padding={8}>
              {adding
                ? "All your ducks are in this channel."
                : "Add a duck to get answers in this channel."}
            </Text>
          )}
          {rows.map((duck) => (
            <DuckRow
              key={duck.id}
              duck={duck.bundled ? { ...duck, title: ["Built-in", duck.title].filter(Boolean).join(" · ") } : duck}
              pressLabel={adding ? `add ${duck.name} to this channel` : `open ${duck.name} settings`}
              onPress={() => {
                if (adding) onAdd(duck.id)
                else {
                  panel.current?.hidePopover()
                  onOpen(duck.id)
                }
              }}
              action={
                adding ? (
                  <Text fontFamily="sans" color={palette.accentDark} aria-hidden>
                    +
                  </Text>
                ) : (
                  <CloseButton
                    label={`remove ${duck.name} from this channel`}
                    onPress={() => onRemove(duck.id)}
                  />
                )
              }
            />
          ))}
        </View>
      </div>
    </>
  )
}

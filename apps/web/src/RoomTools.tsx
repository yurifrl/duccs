import { directDuckId, type ProviderCatalog, type ReplyError, type Room, type RoomKind } from "@duck/contracts"
import { type ChannelDuck, ChannelDucks, type RequestFn } from "@duck/ui"
import type { ComponentProps, ComponentType } from "react"

import { ChannelSettings } from "./ChannelSettings"
import { DeleteChat } from "./DeleteChat"
import type { Files } from "./files/use-files"

/** What only a channel's controls need: its members and its settings can change. */
interface ChannelControls extends Pick<ComponentProps<typeof ChannelDucks>, "onCreateDuck" | "onImportDuck"> {
  catalog: ProviderCatalog | undefined
  /** Adds a duck to the room, or takes it out. */
  onMember(duckId: string, member: boolean): void
}

export interface RoomToolsProps {
  room: Room
  /** What the person sees the room called. */
  label: string
  /** Every duck of the library; each kind of room picks the ones it offers. */
  ducks: readonly ChannelDuck[]
  files: Files
  request: RequestFn
  report(error: ReplyError): void
  onOpenDuck(duckId: string): void
  channel: ChannelControls
}

function DeleteRoom({ room, label, files, request, report }: Omit<RoomToolsProps, "ducks" | "onOpenDuck" | "channel">) {
  return (
    <DeleteChat room={room} label={label} files={files} request={request}
      report={(message) => report({ code: "delete", message })} />
  )
}

function ChannelTools(props: RoomToolsProps) {
  const { room, ducks, request, report, onOpenDuck, channel } = props
  const { catalog, onMember, onCreateDuck, onImportDuck } = channel
  return (
    <>
      <ChannelDucks
        members={ducks.filter((duck) => room.duckIds.includes(duck.id))}
        available={ducks.filter((duck) => !room.duckIds.includes(duck.id))}
        onAdd={(duckId) => onMember(duckId, true)}
        onRemove={(duckId) => onMember(duckId, false)}
        onOpen={onOpenDuck}
        onCreateDuck={onCreateDuck}
        onImportDuck={onImportDuck}
      />
      <ChannelSettings room={room} catalog={catalog} request={request}
        report={(message) => report({ code: "settings", message })}>
        <DeleteRoom {...props} />
      </ChannelSettings>
    </>
  )
}

/** A direct message has no members to change and no settings of its own: what can be set is its duck's. */
function DirectTools(props: RoomToolsProps) {
  const duckId = directDuckId(props.room)
  const duck = props.ducks.find(({ id }) => id === duckId)
  return (
    <>
      {duck && <button type="button" onClick={() => props.onOpenDuck(duck.id)}>Duck settings</button>}
      <DeleteRoom {...props} />
    </>
  )
}

/** What the header offers for the open room, by its kind. */
export const ROOM_TOOLS: Record<RoomKind, ComponentType<RoomToolsProps>> = {
  channel: ChannelTools,
  direct: DirectTools,
}

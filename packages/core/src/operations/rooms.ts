import {
  CommandError, isEnabled, stepsOf, type DuckSpec, type Message, type MessageContextProvider,
  type MessageReservation, type Room, type WakeEvent,
} from "@duck/contracts"
import { routeEvent, type RoutedWake } from "../ducks/router"
import { conversationFor } from "../ducks/resolve"
import type { Core } from "../core"

export interface PostedMessage {
  event: Extract<WakeEvent, { kind: "message" }>
  room: Room
  specs: DuckSpec[]
  routed: RoutedWake[]
  reservation?: MessageReservation
}

type Ports = Pick<
  Core,
  "commands" | "rooms" | "registry" | "roomLog" | "engine"
> & {
  revoke(roomId: string, duckId: string): Promise<void>
  openChannelTabs(roomId: string): Promise<void>
  roster(roomId: string): Promise<DuckSpec[]>
  provider(): MessageContextProvider | undefined
  deliver(post: PostedMessage): void
  cancel(conversationId: string): void
  deleteRoom(roomId: string): Promise<void>
}

export function registerRooms({
  commands,
  revoke,
  rooms,
  registry,
  roomLog,
  engine,
  openChannelTabs,
  roster,
  provider,
  deliver,
  cancel,
  deleteRoom,
}: Ports): void {
  commands.on("room.list", async () => ({ rooms: await rooms.list() }))

  commands.on("message.list", async ({ roomId, after, limit = 50 }) => ({
    messages: await roomLog.messages(roomId, { after, limit }),
  }))

  commands.on("room.create", async (payload) => {
    // A new channel starts with the ducks that are enabled, unless the caller names its own.
    const duckIds =
      payload.duckIds ?? (await registry.list()).filter(isEnabled).map((spec) => spec.id)
    const room = await rooms.create({ name: payload.name, duckIds })
    await openChannelTabs(room.id)
    return room
  })

  commands.on("room.open", async (payload, client) => {
    await rooms.markRead(payload.roomId)
    await client.snapshot(payload.roomId)
    return null
  })

  commands.on("room.read", async (payload) => {
    await rooms.markRead(payload.roomId)
    return null
  })

  commands.on("room.delete", async ({ roomId }) => {
    await deleteRoom(roomId)
    return null
  })

  commands.on("room.clear", async (payload) => {
    const room = await rooms.get(payload.roomId)
    if (room === undefined) throw new Error(`no room "${payload.roomId}"`)
    for (const duckId of room.duckIds) cancel(conversationFor(room.id, duckId))
    // The log and each duck's conversation are independent, so they go at once. A duck that
    // kept its context would answer the next message from a chat nobody can see (§4, §5).
    await Promise.all([
      roomLog.clear(room.id),
      ...room.duckIds.map((duckId) => engine.reset(conversationFor(room.id, duckId))),
    ])
    return null
  })

  commands.on("room.layout.set", async (payload) => {
    const { revision } = await rooms.setLayout(payload)
    return { revision }
  })

  commands.on("room.roster.add", async (payload) => {
    const room = await rooms.addDuck(payload.roomId, payload.duckId)
    return room
  })

  commands.on("room.roster.remove", async (payload) => {
    await revoke(payload.roomId, payload.duckId)
    cancel(conversationFor(payload.roomId, payload.duckId))
    return rooms.removeDuck(payload.roomId, payload.duckId)
  })

  commands.on("message.post", async (payload, client) => {
    const [room, specs] = await Promise.all([rooms.get(payload.roomId), roster(payload.roomId)])
    if (!room) throw new CommandError("invalid", "This chat no longer exists.")
    const source = (message: Message) => ({
      kind: "message" as const, id: message.id, roomId: room.id, message,
    })
    const select = (message: Message) =>
      routeEvent({ room, specs, event: source(message), fanOutPerSave: room.fanOutPerSave })
    let selected: RoutedWake[] | undefined
    const { message, fresh, reservation } = await roomLog.post({
      payload,
      recipients(draft) {
        selected = select(draft)
        return selected.map((item) => item.duckId)
      },
      async reserve(recipients) {
        const { ticket, sendId, contextId } = payload
        if (!ticket || !sendId || !contextId) return
        if (!client.sender || client.surface !== "web") {
          throw new CommandError("forbidden", "Only the capturing app window may share this selection.")
        }
        return provider()?.reserve({
          ticket, contextId, sendId, roomId: room.id, sender: client.sender,
          recipients: recipients.filter((id) => specs.some((spec) => spec.id === id && !spec.blind)),
        })
      },
    })
    if (fresh) deliver({ event: source(message), room, specs, routed: selected ?? select(message), reservation })
    return message.receipt ? { messageId: message.id, logEpoch: message.receipt.logEpoch } : null
  })

  commands.on("message.steps", async (payload) => {
    const message = (await roomLog.messages(payload.roomId)).find(
      (posted) => posted.id === payload.messageId,
    )
    if (message?.turn === undefined) return { steps: [] }
    const { after, until } = message.turn
    const entries = await engine.reader.entries(
      conversationFor(payload.roomId, message.author),
      after === undefined ? {} : { after },
    )
    const end = entries.findIndex((entry) => entry.id === until)
    return { steps: stepsOf(end < 0 ? entries : entries.slice(0, end + 1)) }
  })
}

import {
  CommandError, isEnabled, parallelLimitOf, publicMessagePart, roomsInOrder, stepsOf, type DuckSpec, type Message, type MessageContextProvider,
  type CommandPayloads, type MessageRef, type MessageReservation, type Room, type StoredMessageRef, type WakeEvent,
} from "@duck/contracts"
import type { PictureStore } from "../rooms/pictures"
import type { TurnQueue } from "../ducks/queue"
import { routeEvent, type RoutedWake, threadDucks } from "../ducks/router"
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
  queue: Pick<TurnQueue, "cancel" | "state" | "limit">
  prepareRefs(roomId: string, refs: MessageRef[]): Promise<StoredMessageRef[]>
  pictures: Pick<PictureStore, "add" | "read" | "remove">
  deleteRoom(roomId: string, deleteFiles?: CommandPayloads["room.delete"]["deleteFiles"]): Promise<void>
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
  queue,
  deleteRoom,
  prepareRefs,
  pictures,
}: Ports): void {
  async function existing(roomId: string): Promise<Room> {
    const room = await rooms.get(roomId)
    if (!room) throw new CommandError("invalid", "This chat no longer exists.")
    return room
  }

  commands.on("room.list", async () => ({ rooms: roomsInOrder(await rooms.list()) }))

  commands.on("message.list", async ({ roomId, limit = 50, ...cursor }, client) => {
    const terminal = client.surface === "tui"
    const [page, room] = await Promise.all([
      roomLog.page(roomId, { ...cursor, limit }),
      terminal ? rooms.get(roomId) : undefined,
    ])
    if (!terminal) return { messages: page.messages }
    const activity = (room?.duckIds ?? []).flatMap(duckId => {
      const state = queue.state(conversationFor(roomId, duckId))
      return state === "idle" ? [] : [{ duckId, state }]
    })
    const messages = page.messages.map(message => ({ ...message, parts: message.parts.map(publicMessagePart) }))
    return { ...page, messages, activity }
  })

  commands.on("room.create", async (payload) => {
    // A new channel starts with the ducks that are enabled, unless the caller names its own.
    const duckIds =
      payload.duckIds ?? (await registry.list()).filter(isEnabled).map((spec) => spec.id)
    const room = await rooms.create({ name: payload.name, duckIds })
    await openChannelTabs(room.id)
    return room
  })

  commands.on("room.direct.open", async ({ duckId }) => {
    const spec = await registry.get(duckId)
    if (spec === undefined) throw new CommandError("invalid", "No such duck.")
    return rooms.openDirect({ duckId, name: spec.name })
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

  commands.on("room.delete", async ({ roomId, deleteFiles }) => {
    await deleteRoom(roomId, deleteFiles)
    return null
  })

  commands.on("room.clear", async (payload) => {
    const room = await rooms.get(payload.roomId)
    if (room === undefined) throw new Error(`no room "${payload.roomId}"`)
    for (const duckId of room.duckIds) queue.cancel(conversationFor(room.id, duckId))
    // The log and each duck's conversation are independent, so they go at once. A duck that
    // kept its context would answer the next message from a chat nobody can see (§4, §5).
    await Promise.all([
      roomLog.clear(room.id).then((refs) =>
        pictures.remove(room.id, refs.flatMap((ref) => (ref.kind === "picture" ? [ref.id] : [])))),
      ...room.duckIds.map((duckId) => engine.reset(conversationFor(room.id, duckId))),
    ])
    return null
  })

  commands.on("room.layout.set", async (payload) => {
    const { revision } = await rooms.setLayout(payload)
    return { revision }
  })

  commands.on("room.settings.set", async (payload) => {
    const room = await rooms.setSettings(payload)
    // A raised limit starts the ducks that were waiting for a place.
    queue.limit(room.id, parallelLimitOf(room))
    return room
  })

  commands.on("room.roster.add", async (payload) => {
    const room = await rooms.addDuck(payload.roomId, payload.duckId)
    return room
  })

  commands.on("room.roster.remove", async (payload) => {
    // Asked first, so a refused removal has not already taken the duck's files or stopped its turn.
    await rooms.channel(payload.roomId)
    await revoke(payload.roomId, payload.duckId)
    queue.cancel(conversationFor(payload.roomId, payload.duckId))
    return rooms.removeDuck(payload.roomId, payload.duckId)
  })

  commands.on("picture.add", async ({ roomId, data }) => {
    await existing(roomId)
    return pictures.add(roomId, Buffer.from(data, "base64"))
  })

  commands.on("picture.read", async ({ roomId, id }) => {
    await existing(roomId)
    const { mediaType, bytes } = await pictures.read(roomId, id)
    return { mediaType, data: Buffer.from(bytes).toString("base64") }
  })

  commands.on("message.post", async (payload, client) => {
    const [room, specs] = await Promise.all([existing(payload.roomId), roster(payload.roomId)])
    const source = (message: Message) => ({
      kind: "message" as const, id: message.id, roomId: room.id, message,
    })
    // A reply in a thread goes to the ducks already in it, which is read from the log before the post.
    const thread = threadDucks(payload.threadRoot ? await roomLog.messages(room.id) : [], payload.threadRoot)
    const select = (message: Message) =>
      routeEvent({ room, specs, event: source(message), fanOutPerSave: room.fanOutPerSave, thread })
    let selected: RoutedWake[] | undefined
    const { message, fresh, reservation } = await roomLog.post({
      payload,
      prepareRefs,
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

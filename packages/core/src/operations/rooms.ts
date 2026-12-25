import { isEnabled, stepsOf, YOU_AUTHOR } from "@duck/contracts"
import { conversationFor } from "../ducks/resolve"
import type { Core } from "../core"

type Ports = Pick<
  Core,
  "commands" | "rooms" | "registry" | "roomLog" | "engine" | "hooks" | "wake"
> & { revoke: (roomId: string, duckId: string) => Promise<void>; openChannelTabs: (roomId: string) => Promise<void> }

export function registerRooms({
  commands,
  revoke,
  rooms,
  registry,
  roomLog,
  engine,
  hooks,
  openChannelTabs,
  wake,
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

  commands.on("room.clear", async (payload) => {
    const room = await rooms.get(payload.roomId)
    if (room === undefined) throw new Error(`no room "${payload.roomId}"`)
    // The log and each duck's conversation are independent, so they go at once. A duck that
    // kept its context would answer the next message from a chat nobody can see (§4, §5).
    await Promise.all([
      roomLog.clear(room.id),
      ...room.duckIds.map((duckId) => engine.reset(conversationFor(room.id, duckId))),
    ])
    return null
  })

  commands.on("room.roster.add", async (payload) => {
    const room = await rooms.addDuck(payload.roomId, payload.duckId)
    return room
  })

  commands.on("room.roster.remove", async (payload) => {
    await revoke(payload.roomId, payload.duckId)
    return rooms.removeDuck(payload.roomId, payload.duckId)
  })

  commands.on("message.post", async (payload) => {
    const room = await rooms.get(payload.roomId)
    if (room === undefined) throw new Error(`no room "${payload.roomId}"`)
    const message = await roomLog.append({
      roomId: room.id,
      author: YOU_AUTHOR,
      parts: [{ type: "text", text: payload.text }],
      ...(payload.threadRoot === undefined ? {} : { threadRoot: payload.threadRoot }),
      ...(payload.refs === undefined ? {} : { refs: payload.refs }),
    })
    const posted = await hooks.emit("room.message.posted", { message, room })
    await wake({ kind: "message", id: message.id, roomId: room.id, message }, posted.wake ?? [])
    return null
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

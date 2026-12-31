import {
  type SavePort,
  type SaveTarget,
  type SurfacePort,
  RoomLogSegmentBodySchema,
  RoomSaveRunSchema,
  publicMessagePart,
  roomLine,
} from "@duck/contracts"
import { CommandRefusedError } from "../client/commands"
import type { DocumentStore } from "../storage/documents"
import type { RoomLog } from "./log"
import type { RoomStore } from "./rooms"
import { checkReference } from "./surfaces"

export function openSave(
  targets: Record<string, SaveTarget>,
  rooms: Pick<RoomStore, "get">,
  documents: Pick<DocumentStore, "list">,
  surfaces: Pick<SurfacePort, "read">,
  roomLog: Pick<RoomLog, "page">,
): SavePort {
  async function roomName(id: string) {
    const room = await rooms.get(id)
    if (!room) throw new CommandRefusedError("Room unavailable")
    return room.name
  }

  async function resolveMessage(id: string, roomId?: string) {
    if (roomId !== undefined) {
      // Read the current index in turn with a clear. A retained segment alone cannot authorize an export.
      const [room, { messages }] = await Promise.all([roomName(roomId), roomLog.page(roomId, {})])
      const message = messages.find(item => item.id === id && item.roomId === roomId)
      if (message) return { room, message: { ...message, parts: message.parts.map(publicMessagePart) } }
    } else {
      // Older clients identify messages globally and expect the original parts.
      for (const segment of await documents.list("room-log-segment")) {
        const body = RoomLogSegmentBodySchema.parse(segment.body)
        const message = body.messages.find(item => item.id === id)
        if (message) return { room: await roomName(message.roomId), message }
      }
    }
    throw new CommandRefusedError("Message unavailable")
  }

  return {
    targets: () => Object.values(targets).map(({ id, name }) => ({ id, name })),
    async run(input) {
      const { target, kind, id, roomId, version } = input
      const destination = Object.hasOwn(targets, target) && targets[target]
      if (!destination) throw new CommandRefusedError("Unknown save target")
      if (roomId !== undefined && !RoomSaveRunSchema.safeParse(input).success) {
        throw new CommandRefusedError("Invalid room export")
      }
      if (kind === "surface") {
        const stored = await surfaces.read(id, version)
        if (!stored) throw new CommandRefusedError("Surface unavailable")
        const { surface, source } = stored
        checkReference({ roomId, surfaceId: id, version }, surface)
        return destination.save({
          kind,
          title: surface.title,
          room: await roomName(surface.roomId),
          surface,
          body: new TextEncoder().encode(
            typeof source === "string" ? source : JSON.stringify(source),
          ),
        })
      }
      const { room, message } = await resolveMessage(id, roomId)
      return destination.save({ kind, room, title: roomLine(message), parts: message.parts })
    },
  }
}

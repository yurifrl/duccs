import {
  type SavePort,
  type SaveTarget,
  type SurfacePort,
  RoomLogSegmentBodySchema,
  roomLine,
} from "@duck/contracts"
import { CommandRefusedError } from "../client/commands"
import type { DocumentStore } from "../storage/documents"
import type { RoomStore } from "./rooms"

export function openSave(
  targets: Record<string, SaveTarget>,
  rooms: RoomStore,
  documents: DocumentStore,
  surfaces: SurfacePort,
): SavePort {
  async function roomName(id: string) {
    const room = await rooms.get(id)
    if (!room) throw new CommandRefusedError("Room unavailable")
    return room.name
  }

  return {
    targets: () => Object.values(targets).map(({ id, name }) => ({ id, name })),
    async run({ target, kind, id, version }) {
      const destination = Object.hasOwn(targets, target) && targets[target]
      if (!destination) throw new CommandRefusedError("Unknown save target")
      if (kind === "surface") {
        const stored = await surfaces.read(id, version)
        if (!stored) throw new CommandRefusedError("Surface unavailable")
        const { surface, source } = stored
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
      for (const segment of await documents.list("room-log-segment")) {
        const body = RoomLogSegmentBodySchema.parse(segment.body)
        const message = body.messages.find((item) => item.id === id)
        if (message) {
          return destination.save({
            kind,
            title: roomLine(message),
            room: await roomName(message.roomId),
            parts: message.parts,
          })
        }
      }
      throw new CommandRefusedError("Message unavailable")
    },
  }
}

import { randomUUID } from "node:crypto"
import { isOpen, type RoomKind, type Settings } from "@duck/contracts"
import { type DuckCatalog, resolveDuck } from "../ducks/resolve"
import type { Core } from "../core"
import { CommandRefusedError } from "../client/commands"
import { watchPermissions } from "../rooms/watch"

type Ports = Pick<
  Core,
  "commands" | "registry" | "watch" | "rooms" | "session" | "deliveries"
> & {
  catalog: DuckCatalog
  /** The kind whose reply rules a prompt carries; a prompt read for no room gets a channel's. */
  roomKind(roomId?: string): Promise<RoomKind>
  settings?: Settings
  paths?: Core["paths"]
}

export function registerWorkshop({
  commands,
  registry,
  catalog,
  paths,
  settings,
  watch,
  rooms,
  roomKind,
  session,
  deliveries,
}: Ports): void {
  commands.on("prompt.resolve", async (payload, client) => {
    const spec = await registry.get(payload.duckId)
    if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
    const defaultModel = settings?.defaultModel
    const resolved = await resolveDuck(spec, {
      roomId: payload.roomId ?? "",
      kind: await roomKind(payload.roomId),
      catalog,
      defaultModel,
      paths,
    })
    // Capability prompts and hook text can interpolate private plugin configuration.
    const terminal = client.surface === "tui"
    const sections = terminal ? resolved.sections.filter(({ source }) =>
      source === "base" || source === "instructions" || source === "reply-style") : resolved.sections
    return {
      duckId: payload.duckId,
      roomId: payload.roomId,
      system: terminal ? sections.map(section => section.text).join("\n\n") : resolved.system,
      sections,
      tools: resolved.tools.map((t) => ({
        name: t.name,
        description: terminal ? "" : t.description,
        source: resolved.toolSources[t.name] ?? "",
      })),
      input: { instruction: "", digest: "", blind: false },
      model: resolved.model,
      estimate: { tokens: 0, costUsd: 0 },
    }
  })

  commands.on("replay.list", async (payload) => {
    const changes = await watch.changes(payload.roomId)
    return { changes }
  })

  commands.on("replay.run", async (payload) => {
    const spec = payload.spec ?? (await registry.get(payload.duckId))
    if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
    const change = await watch.change(payload.changeId)
    if (!change || (payload.roomId && payload.roomId !== change.roomId)) {
      throw new CommandRefusedError("This recorded change is no longer available.")
    }
    const [room, scope] = await Promise.all([rooms.get(change.roomId), watch.scope(change.roomId)])
    if (!room?.duckIds.includes(payload.duckId) || !watchPermissions(scope, payload.duckId)(change.path)?.context) {
      throw new CommandRefusedError("This duck cannot replay that file with its current permissions.")
    }
    const conversationId = `scratch-replay-${randomUUID()}`
    const instruction = change.diff
      ? `File: ${change.path}\n\n${change.diff}`
      : `File: ${change.path}`
    const report = await session.run({
      roomId: room.id,
      duckId: payload.duckId,
      instruction,
      digest: `replay-${payload.changeId}`,
      ref: `replay-${randomUUID()}`,
      scratch: { conversationId, spec: payload.spec },
    })
    return {
      conversationId,
      parts: report.parts,
      timings: report.timings as Record<string, number>,
      tokens: report.outcome.tokens,
      costUsd: report.outcome.costUsd,
    }
  })

  // The reaction record (§8) is the deliveries that ended: who was woken, why, and how it went.
  commands.on("reactions.list", async (payload) => {
    const ended = (await deliveries.list(payload.roomId)).flatMap((delivery) =>
      isOpen(delivery.state) ? [] : [{ ...delivery, status: delivery.state }])
    const records = ended
      .filter((delivery) => payload.eventId === undefined || delivery.event.id === payload.eventId)
      .map(({ id, roomId, event, duckId, why, queue, hook, status, tokens, costUsd, timings, at }) => ({
        id, roomId, eventId: event.id, duckId, why, queue,
        hook: hook ?? { drop: false, wake: [] },
        status, tokens, costUsd, timings, at,
      }))
    return { records }
  })
}

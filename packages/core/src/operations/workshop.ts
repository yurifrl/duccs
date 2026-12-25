import { randomUUID } from "node:crypto"
import { type Settings } from "@duck/contracts"
import { type DuckCatalog, resolveDuck } from "../ducks/resolve"
import type { Core } from "../core"
import { CommandRefusedError } from "../client/commands"
import { watchPermissions } from "../rooms/watch"

type Ports = Pick<
  Core,
  "commands" | "registry" | "paths" | "watch" | "rooms" | "session" | "reactions"
> & { catalog: DuckCatalog } & { settings: Settings | undefined }

export function registerWorkshop({
  commands,
  registry,
  catalog,
  paths,
  settings,
  watch,
  rooms,
  session,
  reactions,
}: Ports): void {
  commands.on("prompt.resolve", async (payload) => {
    const spec = await registry.get(payload.duckId)
    if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
    const defaultModel = settings?.defaultModel
    const resolved = await resolveDuck(spec, {
      roomId: payload.roomId ?? "",
      catalog,
      defaultModel,
      paths: {
        rooms: paths.rooms,
        ducks: paths.ducks,
        skills: paths.skills,
      },
    })
    return {
      duckId: payload.duckId,
      roomId: payload.roomId,
      system: resolved.system,
      sections: resolved.sections,
      tools: resolved.tools.map((t) => ({
        name: t.name,
        description: t.description,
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
    if (!change) throw new CommandRefusedError("This recorded change is no longer available.")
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

  commands.on("reactions.list", async (payload) => {
    const records = await reactions.list(payload.roomId)
    const filtered =
      payload.eventId === undefined
        ? records
        : records.filter((r) => r.changeId === payload.eventId)
    const mapped = filtered.map((r) => ({
      id: r.id,
      roomId: r.roomId,
      eventId: r.changeId,
      duckId: r.duckId,
      why: r.why,
      queue: r.queue,
      hook: r.hook,
      status: r.status,
      tokens: r.tokens,
      costUsd: r.costUsd,
      timings: r.timings,
      at: r.at,
    }))
    return { records: mapped }
  })
}

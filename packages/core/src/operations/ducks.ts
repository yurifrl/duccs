import { randomUUID } from "node:crypto"
import { type DocumentWrite, type DuckSpec, tabNameOf } from "@duck/contracts"
import type { Core } from "../core"

type Ports = Pick<Core, "commands" | "registry" | "rooms" | "documents" | "session">

export function registerDucks({ commands, registry, rooms, documents, session }: Ports): void {
  /** Carries a renamed tab into the tabs the duck already opened (§3, §6). */
  async function renameTabs(spec: DuckSpec): Promise<void> {
    const writes: DocumentWrite[] = []
    const groups = await Promise.all((await rooms.list()).map((room) => rooms.tabs(room.id)))
    for (const tabs of groups) {
      for (const tab of tabs) {
        if (tab.pinned !== undefined || tab.duckId !== spec.id) continue
        const name = tabNameOf(spec, tab.type)
        if (name === undefined || name === tab.title) continue
        writes.push({ kind: "tab", id: tab.id, body: { ...tab, title: name } })
      }
    }
    if (writes.length > 0) await documents.write(writes)
  }
  commands.on("duck.list", async () => ({
    ducks: (await registry.list()).map(({ id, name }) => ({ id, name })),
  }))

  commands.on("duck.save", async (payload) => {
    if (payload.spec.id !== payload.duckId) {
      throw new Error(`this save names duck "${payload.duckId}" but carries "${payload.spec.id}"`)
    }
    await registry.save(payload.spec)
    await renameTabs(payload.spec)
    return null
  })

  commands.on("duck.versions", async (payload) => {
    return { versions: await registry.versions(payload.duckId) }
  })

  commands.on("duck.rollback", async (payload) => {
    const rolled = await registry.rollback(payload.duckId, payload.version)
    return rolled.spec
  })

  commands.on("duck.memory.set", async (payload) => {
    await documents.write([
      {
        kind: "duck-memory",
        id: payload.duckId,
        body: { duckId: payload.duckId, entries: payload.entries },
      },
    ])
    return null
  })

  commands.on("routine.run", async (payload) => {
    const spec = await registry.get(payload.duckId)
    if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
    const routine = spec.routines.find((r) => r.id === payload.routineId)
    if (routine === undefined)
      throw new Error(`routine "${payload.routineId}" not found on duck "${payload.duckId}"`)
    const allRooms = await rooms.list()
    const room = allRooms.find((r) => r.duckIds.includes(payload.duckId))
    if (room === undefined) throw new Error(`no room found for duck "${payload.duckId}"`)
    await session.run({
      roomId: room.id,
      duckId: payload.duckId,
      instruction: routine.instruction,
      digest: `routine-${payload.routineId}`,
      ref: `routine-${randomUUID()}`,
    })
    return null
  })
}

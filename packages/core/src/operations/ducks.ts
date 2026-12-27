import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { checkVersion, CommandError, DuckMemorySchema, type DuckSpec, type Routine } from "@duck/contracts"
import type { Core } from "../core"

// Plugin triggers and grants can hold credentials or execution settings. A console edit
// changes the visible fields of a versioned spec and never redefines those grants.
const publicRoutine = ({ on }: Routine) => !("config" in on)

function publicSpec(spec: DuckSpec): DuckSpec {
  return {
    ...spec,
    capabilities: spec.capabilities.map(({ id }) => ({ id, config: {} })),
    routines: spec.routines.filter(publicRoutine),
  }
}

function consoleEdit(next: DuckSpec, current?: DuckSpec): DuckSpec {
  const privateRoutines = current?.routines.filter(routine => !publicRoutine(routine)) ?? []
  if (next.driver !== current?.driver || next.origin !== (current?.origin ?? "custom")
    || next.bundled !== current?.bundled || !isDeepStrictEqual(next.tabs, current?.tabs ?? { names: {} })
    || !isDeepStrictEqual(next.capabilities, current ? publicSpec(current).capabilities : [])
    || next.routines.some(routine => !publicRoutine(routine) || privateRoutines.some(other => other.id === routine.id))) {
    throw new CommandError("forbidden", "The terminal cannot change grants, drivers or plugin triggers.")
  }
  // Keep the ordering of hidden triggers, including during an unrelated name change.
  const routines = [...next.routines]
  current?.routines.forEach((routine, index) => {
    if (!publicRoutine(routine)) routines.splice(index, 0, routine)
  })
  return { ...next, capabilities: current?.capabilities ?? [], routines }
}

type Ports = Pick<Core, "commands" | "registry" | "rooms" | "documents" | "session">

export function registerDucks({ commands, registry, rooms, documents, session }: Ports): void {
  commands.on("duck.list", async () => ({
    ducks: (await registry.list()).map(({ id, name }) => ({ id, name })),
  }))

  commands.on("duck.get", async ({ duckId }, client) => {
    const duck = await registry.getVersioned(duckId)
    if (!duck) return null
    return client.surface === "tui" ? { ...duck, spec: publicSpec(duck.spec) } : duck
  })

  commands.on("duck.save", async (payload, client) => {
    if (payload.spec.id !== payload.duckId) {
      throw new Error(`this save names duck "${payload.duckId}" but carries "${payload.spec.id}"`)
    }
    let { spec } = payload
    if (client.surface === "tui") {
      const previous = await registry.getVersioned(payload.duckId)
      checkVersion(payload.expectedVersion, previous?.version ?? 0)
      spec = consoleEdit(spec, previous?.spec)
    }
    await registry.save(spec, payload.expectedVersion)
    return null
  })

  commands.on("duck.versions", async (payload) => {
    return { versions: await registry.versions(payload.duckId) }
  })

  commands.on("duck.rollback", async ({ duckId, version, expectedVersion }, client) => {
    if (client.surface !== "tui") return registry.rollback(duckId, version, expectedVersion)
    const [current, saved] = await Promise.all([registry.getVersioned(duckId), registry.version(duckId, version)])
    checkVersion(expectedVersion, current?.version ?? 0)
    if (!saved || saved.id !== duckId || !isDeepStrictEqual(saved, consoleEdit(publicSpec(saved), current?.spec))) {
      throw new CommandError("forbidden", "This version would change private settings.")
    }
    const rolled = await registry.save(saved, expectedVersion)
    return { ...rolled, spec: publicSpec(rolled.spec) }
  })

  async function memoryKey(duckId: string) {
    if (!await registry.get(duckId)) throw new CommandError("invalid", "No such duck.")
    return { kind: "duck-memory" as const, id: duckId }
  }

  commands.on("duck.memory.get", async ({ duckId }) => {
    const key = await memoryKey(duckId)
    const document = await documents.read(key.kind, key.id)
    const entries = document ? DuckMemorySchema.parse(document.body).entries : []
    return { duckId, entries, version: document?.version ?? 0 }
  })

  commands.on("duck.memory.set", async ({ duckId, expectedVersion, entries }) => {
    const key = await memoryKey(duckId)
    return documents.mutate([{ ...key, expectedVersion }], () => ({
      unit: { documents: [{ ...key, body: { duckId, entries } }] }, result: null,
    }))
  })

  commands.on("routine.run", async (payload) => {
    const spec = await registry.get(payload.duckId)
    if (spec === undefined) throw new Error(`duck "${payload.duckId}" not found`)
    const routine = spec.routines.find((r) => r.id === payload.routineId && (!payload.roomId || publicRoutine(r)))
    if (routine === undefined)
      throw new Error(`routine "${payload.routineId}" not found on duck "${payload.duckId}"`)
    const allRooms = await rooms.list()
    const room = allRooms.find((r) => (!payload.roomId || r.id === payload.roomId) && r.duckIds.includes(payload.duckId))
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

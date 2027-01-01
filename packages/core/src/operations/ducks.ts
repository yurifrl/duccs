import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import {
  checkVersion, CommandError, DuckMemorySchema, grantChanges, publicRoutine,
  type Capability, type DuckSpec, type GrantedCapability, type Settings,
} from "@duck/contracts"
import type { Core } from "../core"
import type { SettingsStore } from "../storage/settings"
import { publicGrant } from "./public-settings"

type Capabilities = Readonly<Record<string, Capability>>
type Ports = Pick<Core, "commands" | "registry" | "documents"> & {
  rooms: Pick<Core["rooms"], "list" | "channels">
  session: Pick<Core["session"], "run">
  settings: Pick<SettingsStore, "read">
  capabilities: Capabilities
}

function publicSpec(spec: DuckSpec, capabilities: Capabilities): DuckSpec {
  return {
    ...spec,
    capabilities: spec.capabilities.map(({ id, config }) => ({ id, config: publicGrant(capabilities[id], config).visible })),
    routines: spec.routines.filter(publicRoutine),
  }
}

function editGrants(
  before: GrantedCapability[], after: GrantedCapability[], capabilities: Capabilities,
  defaults: Settings["capabilityDefaults"], confirmed: string[],
) {
  const previous = new Map(before.map(grant => [grant.id, grant]))
  const ids = new Set(after.map(grant => grant.id))
  const changes = grantChanges(before, after)
  // Tool ownership depends on grant order. Keep existing grants in place and append additions.
  const retained = before.filter(grant => ids.has(grant.id))
  if (previous.size !== before.length || ids.size !== after.length || retained.some((grant, i) => grant.id !== after[i]?.id)
    || changes.length !== confirmed.length || !isDeepStrictEqual(new Set(changes), new Set(confirmed))) {
    throw new CommandError("forbidden", "Confirm the exact capability grants to add or revoke.")
  }
  return after.map(({ id, config }) => {
    const existing = previous.get(id)
    if (!existing && !Object.hasOwn(capabilities, id)) throw new CommandError("forbidden", "Unknown capability.")
    const saved = existing ? existing.config : Object.hasOwn(defaults, id) ? defaults[id] : {}
    return { id, config: publicGrant(capabilities[id], saved).apply(config) }
  })
}

function consoleEdit(
  next: DuckSpec, current: DuckSpec | undefined, capabilities: Capabilities,
  defaults: Settings["capabilityDefaults"] = {}, changes: string[] = [],
): DuckSpec {
  const privateRoutines = current?.routines.filter(routine => !publicRoutine(routine)) ?? []
  if (next.driver !== current?.driver || next.origin !== (current?.origin ?? "custom")
    || next.bundled !== current?.bundled || !isDeepStrictEqual(next.tabs, current?.tabs ?? { names: {} })
    || next.routines.some(routine => !publicRoutine(routine) || privateRoutines.some(other => other.id === routine.id))) {
    throw new CommandError("forbidden", "The terminal cannot change drivers or plugin triggers.")
  }
  // Keep the ordering of hidden triggers, including during an unrelated name change.
  const routines = [...next.routines]
  current?.routines.forEach((routine, index) => {
    if (!publicRoutine(routine)) routines.splice(index, 0, routine)
  })
  const grants = current && !changes.length && isDeepStrictEqual(next.capabilities, publicSpec(current, capabilities).capabilities)
    ? current.capabilities
    : editGrants(current?.capabilities ?? [], next.capabilities, capabilities, defaults, changes)
  return { ...next, capabilities: grants, routines }
}

export function registerDucks({ commands, registry, rooms, documents, session, settings, capabilities }: Ports): void {
  async function savePublic(spec: DuckSpec, expectedVersion: number) {
    try {
      return await registry.save(spec, expectedVersion)
    } catch (error) {
      // The full plugin schema can mention private fields or values in its validation errors.
      if (error instanceof CommandError && error.code === "invalid-settings") {
        throw new CommandError("invalid-settings", "Check the duck and its capability settings.")
      }
      throw error
    }
  }

  commands.on("duck.list", async () => ({
    ducks: (await registry.list()).map(({ id, name }) => ({ id, name })),
  }))

  commands.on("duck.get", async ({ duckId }, client) => {
    const duck = await registry.getVersioned(duckId)
    if (!duck) return null
    return client.surface === "tui" ? { ...duck, spec: publicSpec(duck.spec, capabilities) } : duck
  })

  commands.on("duck.save", async (payload, client) => {
    if (payload.spec.id !== payload.duckId) {
      throw new Error(`this save names duck "${payload.duckId}" but carries "${payload.spec.id}"`)
    }
    const { spec, expectedVersion, grantChanges } = payload
    if (client.surface === "tui") {
      const [previous, defaults] = await Promise.all([
        registry.getVersioned(payload.duckId), grantChanges?.length ? settings.read() : undefined,
      ])
      checkVersion(expectedVersion, previous?.version ?? 0)
      await savePublic(consoleEdit(spec, previous?.spec, capabilities, defaults?.capabilityDefaults, grantChanges), expectedVersion)
    } else await registry.save(spec, expectedVersion)
    return null
  })

  commands.on("duck.versions", async (payload) => {
    return { versions: await registry.versions(payload.duckId) }
  })

  commands.on("duck.rollback", async ({ duckId, version, expectedVersion }, client) => {
    if (client.surface !== "tui") return registry.rollback(duckId, version, expectedVersion)
    const [current, saved] = await Promise.all([registry.getVersioned(duckId), registry.version(duckId, version)])
    checkVersion(expectedVersion, current?.version ?? 0)
    if (!saved || saved.id !== duckId || !isDeepStrictEqual(saved, consoleEdit(publicSpec(saved, capabilities), current?.spec, capabilities))) {
      throw new CommandError("forbidden", "This version would change private settings.")
    }
    const rolled = await savePublic(saved, expectedVersion)
    return { ...rolled, spec: publicSpec(rolled.spec, capabilities) }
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
    // Routines belong to channels; one runs in a direct message only when the caller names it.
    const candidates = await (payload.roomId ? rooms.list() : rooms.channels())
    const room = candidates.find((r) => (!payload.roomId || r.id === payload.roomId) && r.duckIds.includes(payload.duckId))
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

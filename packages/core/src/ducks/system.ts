import { type Capability, type DuckSpec, type Room, type TabType, isSystem } from "@duck/contracts"

import type { RoomStore } from "../rooms/rooms"
import type { DuckRegistry } from "./registry"

/**
 * The rules a system duck lives by (§3), all of them here so no command, store or plugin carries
 * a check of its own. `isSystem` in the contracts says what a system duck is; this says what the
 * core does about it:
 *
 * - it is in every channel: `join` adds it to a room, `joinAll` to the rooms that exist already;
 * - it cannot leave one: `refuseRemoval` answers the roster command;
 * - it cannot be switched off, nor can a duck become or stop being one: `settle` rewrites a save;
 * - its tabs stand: `join` opens one tab per tab type its capabilities bring, where a normal
 *   duck's tab waits for the duck to write into it (§6).
 */
export interface SystemDucks {
  /** Puts every system duck in the room, with its tabs, and returns the room as it then is. */
  join(room: Room): Promise<Room>
  /** `join` for every room there is: after the plugins loaded, a system duck may be new. */
  joinAll(): Promise<void>
  /** Throws, in the one line the client shows, when the duck may not leave a channel. */
  refuseRemoval(duckId: string): Promise<void>
  /**
   * The spec a save may write. Whether a duck is a system duck is decided when it is first
   * stored and never by a later save, and a system duck is never saved switched off.
   */
  settle(spec: DuckSpec): Promise<DuckSpec>
}

export interface SystemDucksOptions {
  registry: DuckRegistry
  rooms: RoomStore
  capabilities: Readonly<Record<string, Capability>>
  tabTypes: Readonly<Record<string, TabType>>
  /** The name the duck's config gives its tab of one type, when it sets one (§6). */
  tabName: (duckId: string, type: string) => Promise<string | undefined>
}

export function openSystemDucks(options: SystemDucksOptions): SystemDucks {
  const { registry, rooms, capabilities, tabTypes } = options

  async function all(): Promise<DuckSpec[]> {
    return (await registry.list()).filter(isSystem)
  }

  /** The tab types a duck's granted capabilities bring, each once, in grant order. */
  function tabTypesOf(spec: DuckSpec): string[] {
    return [...new Set(spec.capabilities.flatMap((grant) => capabilities[grant.id]?.tabTypes ?? []))]
  }

  async function join(room: Room, ducks: readonly DuckSpec[]): Promise<Room> {
    let joined = room
    for (const spec of ducks) {
      if (!joined.duckIds.includes(spec.id)) joined = await rooms.addDuck(joined.id, spec.id)
      for (const type of tabTypesOf(spec)) {
        await rooms.openTab({
          roomId: joined.id,
          duckId: spec.id,
          type,
          title: (await options.tabName(spec.id, type)) ?? tabTypes[type]?.title ?? type,
        })
      }
    }
    return joined
  }

  return {
    async join(room) {
      return join(room, await all())
    },

    async joinAll() {
      const ducks = await all()
      if (ducks.length === 0) return
      for (const room of await rooms.list()) await join(room, ducks)
    },

    async refuseRemoval(duckId) {
      const spec = await registry.get(duckId)
      if (spec !== undefined && isSystem(spec)) {
        throw new Error(`${spec.name} is a system duck: it is part of every channel`)
      }
    },

    async settle(spec) {
      const stored = await registry.get(spec.id)
      const system = stored !== undefined && isSystem(stored)
      if (system) {
        const { enabled: _enabled, ...kept } = spec
        return { ...kept, origin: "system" }
      }
      if (!isSystem(spec)) return spec
      // A save cannot make a system duck: it keeps what the duck was, or is a duck of yours.
      return { ...spec, origin: stored?.origin ?? "custom" }
    },
  }
}

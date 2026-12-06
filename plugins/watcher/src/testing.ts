import type {
  CardOpen,
  CardSettle,
  Digest,
  RoomState,
  RoomWatch,
  WatchList,
  WatchPort,
} from "@duck/contracts"

/**
 * The core's half, in memory, for the tests: the host tables the watcher writes
 * through `WatchPort`, with the same ordering guarantees a real table has — a
 * write is visible to the next read — and nothing else.
 */

const POLL_MS = 5
const DEFAULT_TIMEOUT_MS = 5000

export interface FakePort extends WatchPort {
  /** Every running card the watcher opened, in order. */
  readonly opened: CardOpen[]
  /** Every settle the watcher handed the core, in order. */
  readonly settled: CardSettle[]
  /** Every catch-up digest, in order. */
  readonly digests: Digest[]
  /** Every failure the watcher reported; a test fails when one appears. */
  readonly reports: { context: string; error: unknown }[]
  /** The state each room's watch has written, by room id. */
  readonly states: Map<string, RoomState>
  /** Replaces a room's watch list the way `watch.set` does, and notifies the listeners. */
  watchRoom(roomId: string, paths: string[]): void
  /** Resolves once `condition` holds, or throws naming what never happened. */
  waitFor(condition: () => boolean, description: string, timeoutMs?: number): Promise<void>
}

export function createFakePort(projectRoot: string): FakePort {
  const lists: RoomWatch[] = []
  const listeners = new Set<() => void>()
  const opened: CardOpen[] = []
  const settled: CardSettle[] = []
  const digests: Digest[] = []
  const reports: { context: string; error: unknown }[] = []
  const states = new Map<string, RoomState>()
  let cards = 0

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  return {
    projectRoot,
    opened,
    settled,
    digests,
    reports,
    states,

    lists: async () => lists.slice(),

    onListsChanged(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async setList(list: WatchList) {
      const existing = lists.find((room) => room.roomId === list.roomId)
      if (existing) existing.watch = list
      else lists.push({ roomId: list.roomId, watch: list })
      notify()
    },

    async state(roomId) {
      return states.get(roomId) ?? { files: [] }
    },

    async saveState(roomId, state) {
      states.set(roomId, state)
    },

    async openCard(card) {
      opened.push(card)
      cards += 1
      return `running-${cards}`
    },

    async settleCard(card) {
      settled.push(card)
    },

    async noteDigest(digest) {
      digests.push(digest)
    },

    report(context, error) {
      reports.push({ context, error })
    },

    watchRoom(roomId, paths) {
      void this.setList({ roomId, paths })
    },

    async waitFor(condition, description, timeoutMs = DEFAULT_TIMEOUT_MS) {
      const deadline = Date.now() + timeoutMs
      while (!condition()) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${description}`)
        await Bun.sleep(POLL_MS)
      }
    },
  }
}

/** One room's watch list, as `watch.set` would write it. */
export function roomWatch(roomId: string, paths: string[]): RoomWatch {
  return { roomId, watch: { roomId, paths } }
}

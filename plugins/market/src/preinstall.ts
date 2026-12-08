import type { MarketSource, TaskDefinition } from "@duck/contracts"

/** The key family that remembers what was already installed for a person, by row id. */
const PREFIX = "preinstalled/"

/**
 * Installs what one source lists, once (§9): the ducks an install starts with are ordinary
 * marketplace rows, added for the person the first time the app runs. Each row is remembered
 * in the plugin's durable state, so a duck the person later changes is never written over and a
 * row a later build adds is installed when it first appears.
 */
export function createPreinstallTask(source: MarketSource): TaskDefinition {
  return {
    id: `preinstall-${source.id}`,
    start(services, state) {
      let stopped = false
      void (async () => {
        for (const entry of await source.list()) {
          if (stopped) return
          const key = `${PREFIX}${entry.id}`
          if ((await state.get(key)) !== undefined) continue
          // A duck the person already has under this id is theirs; it is left as it is.
          if (entry.kind !== "duck" || (await services.ducks.get(entry.id)) === undefined) {
            await source.install({ entryId: entry.id })
          }
          await state.set(key, { at: Date.now() })
        }
      })().catch((error: unknown) => {
        process.stderr.write(`market: preinstall of ${source.id} failed: ${String(error)}\n`)
      })
      return () => {
        stopped = true
      }
    },
  }
}

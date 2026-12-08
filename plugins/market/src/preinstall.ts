import type { TaskDefinition } from "@duck/contracts"

import type { FolderSource } from "./definitions/folder-source"

/** The key family that remembers what was already added for a person, by row id. */
const PREFIX = "preinstalled/"

/**
 * Adds, once, the rows whose own definition asks for it with `addOnFirstStart` (§9). Which ducks
 * an install starts with is therefore said by each duck's file and by nothing else: no list of
 * them exists in code. A row is remembered in the plugin's durable state the first time it is
 * seen, so a duck the person later changes is never written over, and a file that appears in a
 * later build or a later folder is added when it first appears.
 */
export function createPreinstallTask(sources: readonly FolderSource[]): TaskDefinition {
  return {
    id: "add-on-first-start",
    start(services, state) {
      let stopped = false
      void (async () => {
        for (const source of sources) {
          for (const entryId of source.addedOnFirstStart()) {
            if (stopped) return
            const key = `${PREFIX}${entryId}`
            if ((await state.get(key)) !== undefined) continue
            // A duck the person already has under this id is theirs; it is left as it is.
            if ((await services.ducks.get(entryId)) === undefined) {
              await source.install({ entryId })
            }
            await state.set(key, { at: Date.now() })
          }
        }
      })().catch((error: unknown) => {
        process.stderr.write(`market: adding on first start failed: ${String(error)}\n`)
      })
      return () => {
        stopped = true
      }
    },
  }
}

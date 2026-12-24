import type { CoreServices } from "@duck/contracts"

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
export async function preinstall(
  sources: readonly FolderSource[],
  { ducks, state }: Pick<CoreServices, "ducks" | "state">,
): Promise<void> {
  // Preserve folder priority for duplicate IDs. Distinct definitions can install together.
  const selected = new Map<string, FolderSource>()
  for (const source of sources) {
    for (const id of source.addedOnFirstStart()) if (!selected.has(id)) selected.set(id, source)
  }
  await Promise.all(
    [...selected].map(async ([entryId, source]) => {
      const key = PREFIX + entryId
      if ((await state.get(key)) !== undefined) return
      if ((await ducks.get(entryId)) === undefined) await source.install({ entryId })
      await state.set(key, { at: Date.now() })
    }),
  )
}

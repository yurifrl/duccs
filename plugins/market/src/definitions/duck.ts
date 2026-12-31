import { DuckDefinitionSchema, duckFromDefinition } from "@duck/contracts"

import { issue } from "./issue"
import type { DefinitionReader } from "./reader"

/**
 * A duck written as a file (§3, §9): the fields of a duck's spec, with everything that has a
 * default left out. Installing it commits the spec, so a duck from a file and one made in the
 * interface are the same document afterwards and are edited the same way.
 */
export const duckReader: DefinitionReader = {
  kind: "duck",
  read(file) {
    const definition = DuckDefinitionSchema.safeParse(file.body)
    if (!definition.success) throw new Error(`${file.path}: ${issue(definition.error)}`)
    const spec = duckFromDefinition(definition.data, file.stem, "installed")
    return {
      installs: spec.id,
      entry: {
        ...file.row,
        id: spec.id,
        kind: "duck",
        name: spec.name,
        tagline: file.row.tagline === "" ? spec.title : file.row.tagline,
        description: spec.description,
      },
      spec,
      install: (host, expectedVersion) => host.ducks.save(spec, expectedVersion),
    }
  },
}

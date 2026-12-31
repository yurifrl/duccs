import { isDeepStrictEqual } from "node:util"
import { z } from "zod"

import {
  type Capability, type DocumentEnvelope, DuckInstallSpecSchema, type DuckSpec, DuckSpecSchema,
} from "@duck/contracts"

import { normalizedSpec } from "./grants"

// A collision keeps the person's original ID, room membership and history. Only the
// host uses this namespace for a shipped ID, so a later upgrade can find its copy.
const ALTERNATE = /^bundled-\d+-(.+)$/u
const BundledDefinitionSchema = DuckInstallSpecSchema.strict().extend({
  id: DuckInstallSpecSchema.shape.id.refine((id) => !ALTERNATE.test(id), "Reserved bundled duck ID"),
  origin: z.literal("installed"),
  bundled: z.never().optional(),
})

/** Plan the complete startup reconciliation before saving anything. Compare legacy
 * names after the same grant migration a normal save applies. */
export function bundledUpdates(
  definitions: readonly DuckSpec[],
  documents: readonly DocumentEnvelope[],
  capabilities: Readonly<Record<string, Capability>>,
): { spec: DuckSpec; expectedVersion: number }[] {
  const occupied = new Map<string, DocumentEnvelope>()
  const installed = new Map<string, string>()
  for (const document of documents) {
    if (document.id.includes("@")) continue
    occupied.set(document.id, document)
    const spec = DuckSpecSchema.safeParse(document.body).data
    if (spec?.bundled && spec.id === document.id) {
      installed.set(ALTERNATE.exec(spec.id)?.[1] ?? spec.id, spec.id)
    }
  }

  const claimed = new Set<string>()
  return definitions.flatMap((definition) => {
    const source = normalizedSpec(BundledDefinitionSchema.parse(definition), capabilities, true)
    if (claimed.has(source.id)) throw new Error(`Duplicate bundled duck ID "${source.id}"`)
    claimed.add(source.id)
    let id = installed.get(source.id)
    if (!id) {
      id = source.id
      const original = occupied.get(id)
      if (original) {
        const legacy = DuckSpecSchema.strict().safeParse(original.body).data
        if (!legacy || !isDeepStrictEqual(normalizedSpec(legacy, capabilities, true), source)) {
          let sequence = 1
          while (occupied.has(id)) id = `bundled-${sequence++}-${source.id}`
        }
      }
    }

    const current = occupied.get(id)
    const spec: DuckSpec = { ...source, id, bundled: true }
    if (isDeepStrictEqual(current?.body, spec)) return []
    return [{ spec, expectedVersion: current?.version ?? 0 }]
  })
}

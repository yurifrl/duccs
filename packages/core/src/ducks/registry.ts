import { type Capability, type DuckSpec, DuckSpecSchema } from "@duck/contracts"

import type { DocumentStore } from "../storage/documents"
import { automaticPage, normalizedSpec, renamedPage, validatedSpec } from "./grants"

/**
 * The duck registry (§3, §8): a duck is one versioned document, and every save
 * writes a new version, so a prompt can be rolled back. The live document holds
 * the current spec under the duck's id; each version is also kept under
 * `<duckId>@<n>`, written in the same commit, so history is never half a save.
 */

const SPEC_KIND = "duck-spec" as const

/** The document id of one saved version. */
export function versionDocumentId(duckId: string, version: number): string {
  return `${duckId}@${version}`
}

/**
 * A stored spec read back under the schema this build knows. A spec a newer or
 * older shape wrote (a duck kind this build no longer has) is not a duck here.
 */
function specFrom(body: unknown): DuckSpec | undefined {
  const parsed = DuckSpecSchema.safeParse(body)
  return parsed.success ? parsed.data : undefined
}

export interface VersionedDuck {
  spec: DuckSpec
  version: number
}

export interface DuckRegistryOptions {
  documents: DocumentStore
  capabilities?: Readonly<Record<string, Capability>>
}

export interface DuckRegistry {
  /** An absent base creates a duck. Editing requires the live document's version. */
  save(spec: DuckSpec, expectedVersion?: number): Promise<VersionedDuck>
  get(duckId: string): Promise<DuckSpec | undefined>
  list(): Promise<DuckSpec[]>
  /** One saved version, or `undefined` when that version was never written. */
  version(duckId: string, version: number): Promise<DuckSpec | undefined>
  /** The versions this duck has, ascending. */
  versions(duckId: string): Promise<number[]>
  /** Writes an old version forward as the next one, and returns it. */
  rollback(duckId: string, version: number, expectedVersion: number): Promise<VersionedDuck>
}

export function openDuckRegistry(options: DuckRegistryOptions): DuckRegistry {
  const { documents, capabilities = {} } = options

  function currentSpec(body: unknown): DuckSpec | undefined {
    const spec = specFrom(body)
    return spec && normalizedSpec(spec, capabilities)
  }

  async function versions(duckId: string): Promise<number[]> {
    const stored = await documents.list(SPEC_KIND)
    const prefix = versionDocumentId(duckId, 0).slice(0, -1)
    return stored
      .filter((document) => document.id.startsWith(prefix) && document.id !== duckId)
      .map((document) => Number(document.id.slice(prefix.length)))
      .filter((version) => Number.isInteger(version))
      .sort((a, b) => a - b)
  }

  async function readVersion(duckId: string, version: number): Promise<DuckSpec | undefined> {
    const document = await documents.read(SPEC_KIND, versionDocumentId(duckId, version))
    return document === undefined ? undefined : currentSpec(document.body)
  }

  async function save(spec: DuckSpec, expectedVersion = 0): Promise<VersionedDuck> {
    const parsed = DuckSpecSchema.parse(spec)
    if (parsed.id.includes("@")) throw new Error("A duck id cannot contain the version separator @")
    const version = expectedVersion + 1
    const live = { kind: SPEC_KIND, id: parsed.id }
    const history = { kind: SPEC_KIND, id: versionDocumentId(parsed.id, version) }
    // Reserve the affected tabs in the same transaction. A concurrent manual rename
    // or pin must win, even if it lands between discovery and acquiring the turn.
    const pages = expectedVersion === 0 ? [] : (await documents.list("tab"))
      .filter((doc) => automaticPage(doc, parsed.id))
      .map(({ id }) => ({ kind: "tab" as const, id }))
    return documents.mutate(
      [{ ...live, expectedVersion }, { ...history, expectedVersion: 0 }, ...pages],
      ([current, , ...tabs]) => {
        const next = validatedSpec(parsed, currentSpec(current?.body), capabilities)
        const updates = tabs.flatMap((doc) => {
          const tab = automaticPage(doc, parsed.id)
          const body = tab && renamedPage(tab, next.capabilities, capabilities)
          return body ? [{ kind: "tab" as const, id: body.id, body }] : []
        })
        return {
          unit: { documents: [{ ...live, body: next }, { ...history, body: next }, ...updates] },
          result: { spec: next, version },
        }
      },
    )
  }

  return {
    save,

    async get(duckId) {
      const document = await documents.read(SPEC_KIND, duckId)
      return document === undefined ? undefined : currentSpec(document.body)
    },

    async list() {
      const stored = await documents.list(SPEC_KIND)
      return stored
        .filter((document) => !document.id.includes("@"))
        .flatMap((document) => {
          const spec = currentSpec(document.body)
          return spec === undefined ? [] : [spec]
        })
    },

    version: readVersion,

    versions,

    async rollback(duckId, version, expectedVersion) {
      const spec = await readVersion(duckId, version)
      if (spec === undefined) throw new Error(`no version ${version} of duck "${duckId}"`)
      return save(spec, expectedVersion)
    },
  }
}

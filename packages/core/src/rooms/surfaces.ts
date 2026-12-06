import { createHash, randomUUID } from "node:crypto"

import {
  type DocumentWrite,
  type HostDatabase,
  type Surface,
  SurfaceSchema,
  type SurfaceRenderer,
  SurfaceRendererSchema,
  type Tab,
  TabSchema,
} from "@duck/contracts"

import type { DocumentStore } from "../storage/documents"

/**
 * Surfaces (§6): a versioned structure plus the bytes it points at. A version is
 * one `surface` document named `<surfaceId>@<version>`, so an older version
 * stays readable after a newer one lands; a body is stored once under the hash
 * of its bytes, so a patch that leaves a body alone writes no bytes.
 *
 * A canvas is the same surface with `placement: "tab"`, and it brings the tab
 * it lives in.
 */

/** The document id of one surface version. */
export function surfaceDocumentId(surfaceId: string, version: number): string {
  return `${surfaceId}@${version}`
}

/** The tab a canvas surface owns. */
export function surfaceTabId(surfaceId: string): string {
  return `tab_${surfaceId}`
}

export interface SurfaceInput {
  roomId: string
  duckId: string
  renderer: SurfaceRenderer | string
  placement: "inline" | "tab"
  title?: string
  /** The layout: what the renderer walks. */
  structure: unknown
  /** The data it points at. */
  body: unknown
}

export interface SurfaceWriteInput {
  structure: unknown
  body: unknown
  title?: string
}

/** One surface version with the bytes it resolves to. */
export interface StoredSurface {
  surface: Surface
  structure: unknown
  body: unknown
}

export interface SurfaceStoreOptions {
  documents: DocumentStore
  host: HostDatabase
}

export interface SurfaceStore {
  create(input: SurfaceInput): Promise<StoredSurface>
  /** Writes version N+1, reusing any body whose bytes did not change. */
  write(surfaceId: string, input: SurfaceWriteInput): Promise<StoredSurface>
  /** One version, the newest when `version` is left out. */
  read(surfaceId: string, version?: number): Promise<StoredSurface | undefined>
  /** Every version of one surface, oldest first. */
  versions(surfaceId: string): Promise<Surface[]>
  /** The surfaces and canvases of one room, newest version of each. */
  list(roomId: string): Promise<StoredSurface[]>
}

export function openSurfaceStore(options: SurfaceStoreOptions): SurfaceStore {
  const { documents, host } = options

  async function putBody(body: unknown): Promise<string> {
    const hash = digest(body)
    await host.run(
      "INSERT INTO surface_body (hash, body) VALUES (?, ?) ON CONFLICT(hash) DO NOTHING",
      hash,
      JSON.stringify(body ?? null),
    )
    return hash
  }

  async function readBody(hash: string): Promise<unknown> {
    const row = await host.get<{ body: string }>("SELECT body FROM surface_body WHERE hash = ?", hash)
    return row === undefined ? undefined : JSON.parse(row.body)
  }

  async function hydrate(surface: Surface): Promise<StoredSurface> {
    const [structure, body] = await Promise.all([
      readBody(surface.contentHash),
      readBody(surface.bodyHash),
    ])
    return { surface, structure, body }
  }

  async function versionsOf(surfaceId: string): Promise<Surface[]> {
    const stored = await documents.list("surface")
    return stored
      .filter((document) => document.id.startsWith(`${surfaceId}@`))
      .map((document) => SurfaceSchema.parse(document.body))
      .sort((a, b) => a.version - b.version)
  }

  async function latest(surfaceId: string): Promise<Surface | undefined> {
    return (await versionsOf(surfaceId)).at(-1)
  }

  async function commitVersion(
    surface: Omit<Surface, "contentHash" | "bodyHash">,
    input: SurfaceWriteInput,
  ): Promise<StoredSurface> {
    const contentHash = await putBody(input.structure)
    const bodyHash = await putBody(input.body)
    const stored: Surface = SurfaceSchema.parse({ ...surface, contentHash, bodyHash })
    const writes: DocumentWrite[] = [
      { kind: "surface", id: surfaceDocumentId(surface.id, surface.version), body: stored },
    ]
    if (surface.placement === "tab") {
      const tab: Tab = TabSchema.parse({
        id: surfaceTabId(surface.id),
        roomId: surface.roomId,
        duckId: surface.ownerDuckId,
        type: `canvas.${surface.renderer}`,
        title: surface.title,
      })
      writes.push({ kind: "tab", id: tab.id, body: tab })
    }
    await documents.commit({ documents: writes })
    return hydrate(stored)
  }

  return {
    create(input) {
      return commitVersion(
        {
          id: `surface_${randomUUID()}`,
          roomId: input.roomId,
          ownerDuckId: input.duckId,
          renderer: SurfaceRendererSchema.parse(input.renderer),
          placement: input.placement,
          title: input.title ?? "",
          version: 1,
        },
        { structure: input.structure, body: input.body },
      )
    },

    async write(surfaceId, input) {
      const current = await latest(surfaceId)
      if (current === undefined) throw new Error(`no surface "${surfaceId}" to write`)
      return commitVersion(
        {
          id: current.id,
          roomId: current.roomId,
          ownerDuckId: current.ownerDuckId,
          renderer: current.renderer,
          placement: current.placement,
          title: input.title ?? current.title,
          version: current.version + 1,
        },
        input,
      )
    },

    async read(surfaceId, version) {
      if (version === undefined) {
        const current = await latest(surfaceId)
        return current === undefined ? undefined : hydrate(current)
      }
      const document = await documents.read("surface", surfaceDocumentId(surfaceId, version))
      return document === undefined ? undefined : hydrate(SurfaceSchema.parse(document.body))
    },

    versions: versionsOf,

    async list(roomId) {
      const newest = new Map<string, Surface>()
      for (const document of await documents.list("surface")) {
        const surface = SurfaceSchema.parse(document.body)
        if (surface.roomId !== roomId) continue
        const previous = newest.get(surface.id)
        if (previous === undefined || previous.version < surface.version) {
          newest.set(surface.id, surface)
        }
      }
      const stored: StoredSurface[] = []
      for (const surface of newest.values()) stored.push(await hydrate(surface))
      return stored.sort((a, b) => a.surface.id.localeCompare(b.surface.id))
    },
  }
}

/**
 * The hash a body is stored under: its canonical JSON, so two writes of equal
 * data are one row and a patch reuses unchanged bytes (§6).
 */
export function digest(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex")
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const fields = entries.map(([key, field]) => `${JSON.stringify(key)}:${canonical(field)}`)
  return `{${fields.join(",")}}`
}

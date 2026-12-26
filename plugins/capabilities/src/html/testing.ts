import {
  PageNamingSchema,
  pageUrl,
  previewUrl,
  type CoreServices,
  type DocumentWrite,
  type PageServer,
  type StoredSurface,
  type Surface,
  type SurfaceInput,
  type StatePort,
  type SurfacePort,
  type SurfaceWriteInput,
  type ToolContext,
} from "@duck/contracts"

import { callContext, fakeCore, type FakeCore } from "../test-support"

/** The plugin's own key-value, in memory for a test: the host's `StatePort` (§2, §5). */
export function fakeState(): StatePort {
  const entries = new Map<string, unknown>()
  return {
    async get<T>(key: string) {
      return entries.get(key) as T | undefined
    },
    async set(key, value) {
      entries.set(key, value)
    },
    async delete(key) {
      entries.delete(key)
    },
    async list<T>(prefix: string) {
      return [...entries.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value: value as T }))
    },
  }
}

/**
 * The surface store and page server behind the html tools, in memory (the same
 * idea as `../test-support`): `fakeCore` refuses surfaces because no capability's
 * own tools could write one before this plugin, so this fills the two ports a
 * page tool reaches and records what they were handed.
 */
export interface FakePageCore extends FakeCore {
  /** Every version written, in the order the tools wrote them. */
  versions: StoredSurface[]
  /** The bytes published per `<surfaceId>/v<version>` (§6). */
  published: Map<string, Readonly<Record<string, string>>>
  /** The plugin's own key-value, which a tool caches a fetched list in (§2, §5). */
  state: StatePort
  /** The context a page tool runs in, over these services. */
  context(overrides?: Partial<ToolContext>): ToolContext
}

function surfaceOf(
  input: SurfaceInput,
  version: number,
  id: string,
  sourceHash: string,
): Surface {
  return {
    id,
    roomId: input.roomId,
    ownerDuckId: input.duckId,
    renderer: input.renderer,
    placement: input.placement,
    ...PageNamingSchema.parse(input),
    title: input.title ?? "",
    version,
    sourceHash,
    ...(input.frame === undefined ? {} : { frame: input.frame }),
  }
}

export function fakePageCore(seed: DocumentWrite[] = []): FakePageCore {
  const core = fakeCore(seed)
  const versions: StoredSurface[] = []
  const published = new Map<string, Readonly<Record<string, string>>>()

  const newestOf = (surfaceId: string): StoredSurface | undefined =>
    versions.filter((stored) => stored.surface.id === surfaceId).at(-1)

  const surfaces: SurfacePort = {
    async create(input: SurfaceInput) {
      const version = 1
      const id = `surface-${versions.length + 1}`
      const stored = {
        surface: surfaceOf(input, version, id, `source-${id}-${version}`),
        source: input.source,
      }
      versions.push(stored)
      return stored
    },
    async write(surfaceId: string, input: SurfaceWriteInput) {
      const previous = newestOf(surfaceId)
      if (previous === undefined) throw new Error(`no surface "${surfaceId}"`)
      const version = previous.surface.version + 1
      const stored = {
        surface: {
          ...previous.surface,
          version,
          title: input.title ?? previous.surface.title,
          sourceHash: `source-${surfaceId}-${version}`,
        },
        source: input.source ?? previous.source,
      }
      versions.push(stored)
      return stored
    },
    async draft(_conversationId: string, surfaceId: string, input: SurfaceWriteInput) {
      return await surfaces.write(surfaceId, input)
    },
    async promote() {
      return []
    },
    async read(surfaceId: string, version?: number) {
      const found = versions.filter(
        (stored) =>
          stored.surface.id === surfaceId &&
          (version === undefined || stored.surface.version === version),
      )
      return found.at(-1)
    },
    async versions(surfaceId: string) {
      return versions
        .filter((stored) => stored.surface.id === surfaceId)
        .map((stored) => stored.surface)
    },
    async list(roomId: string) {
      const newest = new Map<string, StoredSurface>()
      for (const stored of versions) {
        if (stored.surface.roomId !== roomId) continue
        newest.set(stored.surface.id, stored)
      }
      return [...newest.values()]
    },
    async listTabs() {
      return []
    },
  }

  /** The origin a stub page answers on: absolute, on the port pages live on (§6). */
  const PAGES_ORIGIN = "http://127.0.0.1:9"
  const pages: PageServer = {
    file: (pluginId, path) => `/plugin/${pluginId}/${path}`,
    page: (roomId, surfaceId, version) => pageUrl(PAGES_ORIGIN, roomId, surfaceId, version),
    publish(surfaceId, version, files) {
      published.set(`${surfaceId}/v${version}`, files)
    },
    preview(entryId, files) {
      published.set(`preview/${entryId}`, files)
      return previewUrl(PAGES_ORIGIN, entryId)
    },
  }

  const state = fakeState()
  const services: CoreServices = { ...core.services, surfaces, pages, state }

  return {
    ...core,
    services,
    versions,
    published,
    state,
    context(overrides: Partial<ToolContext> = {}) {
      return callContext(core, { services, capabilityId: "html", ...overrides })
    },
  }
}

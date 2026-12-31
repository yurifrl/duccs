import { createHash, randomUUID } from "node:crypto"

import {
  type CanvasTab,
  CommandError,
  type DocumentWrite,
  type HostDatabase,
  PageNamingSchema,
  type StoredSurface,
  type Surface,
  SurfaceSchema,
  type SurfacePort,
  type SurfaceWriteInput,
  type Tab,
  TabSchema,
  tabTypeOf,
  type Unread,
  UnreadSchema,
} from "@duck/contracts"

import type { DocumentStore } from "../storage/documents"
import { unreadDocumentId } from "./log"

/**
 * Surfaces (§6): a versioned source. A version is one `surface` document named
 * `<surfaceId>@<version>`, so an older version stays readable after a newer one
 * lands; the source is stored once under the hash of its bytes, so a version
 * that leaves the bytes alone writes none.
 *
 * A call that builds a canvas drafts first: its progress commits write the
 * source the next version would have, on the surface's draft document, and the
 * version appears only when the call's result promotes it — so a call that dies
 * leaves the room on the version it had (§6 steps 2–4).
 *
 * A surface with `placement: "tab"` brings the tab it lives in, and the tab's
 * type comes from the renderer through `tabTypeOf`, never from an id built here
 * (§6).
 */

/** A scoped reference can only resolve to a published version of the named page in its room. */
export function checkReference(ref: { roomId?: string; surfaceId: string; version?: number }, surface: Surface): void {
  if (ref.roomId === undefined) return
  if (surface.roomId !== ref.roomId || surface.id !== ref.surfaceId || surface.draft
    || (ref.version !== undefined && surface.version !== ref.version)) {
    throw new CommandError("refused", "Surface version unavailable in this room.")
  }
}

/** The document id of one surface version. */
export function surfaceDocumentId(surfaceId: string, version: number): string {
  return `${surfaceId}@${version}`
}

/** The prefix a canvas tab's id carries, so the surface it shows is readable back (§6). */
const CANVAS_TAB_ID_PREFIX = "tab_"

/** The tab a surface owns. */
export function surfaceTabId(surfaceId: string): string {
  return `${CANVAS_TAB_ID_PREFIX}${surfaceId}`
}

/** The surface a tab shows, from the tab's id (§6). */
export function surfaceIdOfTab(tabId: string): string {
  return tabId.startsWith(CANVAS_TAB_ID_PREFIX)
    ? tabId.slice(CANVAS_TAB_ID_PREFIX.length)
    : tabId
}

/** Where a surface's draft waits: no version in the id, so it never reads as one (§6). */
export function surfaceDraftId(surfaceId: string): string {
  return `${surfaceId}@draft`
}

/** The tab a surface is drawn in, as the client lists it (§6). */
function tabOf(surface: Surface): Tab {
  return TabSchema.parse({
    id: surfaceTabId(surface.id),
    roomId: surface.roomId,
    duckId: surface.ownerDuckId,
    type: tabTypeOf(surface.renderer),
    renderer: surface.renderer,
    surfaceId: surface.id,
    ...PageNamingSchema.parse(surface),
    title: surface.title,
    pinned: false,
  })
}

export interface SurfaceStoreOptions {
  documents: DocumentStore
  host: HostDatabase
  now?: () => number
}

/**
 * The store a call drives: the contract's port, plus the failure path. A call
 * that dies never promotes, so its drafts are dropped rather than left for the
 * next call in the conversation to publish (§6 steps 2–4).
 */
export interface SurfaceStore extends SurfacePort {
  published(roomId: string): Promise<Surface[]>
  discard(conversationId: string): Promise<void>
}

export function openSurfaceStore(options: SurfaceStoreOptions): SurfaceStore {
  const { documents, host } = options
  const now = options.now ?? Date.now
  const drafted = new Map<string, Set<string>>()

  async function published(roomId: string): Promise<Surface[]> {
    const newest = new Map<string, Surface>()
    for (const document of await documents.list("surface")) {
      const surface = SurfaceSchema.parse(document.body)
      if (surface.roomId !== roomId) continue
      // A draft document names no version, so it is never a room's newest (§6).
      if (!isVersion(surface.id, document.id)) continue
      const previous = newest.get(surface.id)
      if (previous === undefined || previous.version < surface.version) {
        newest.set(surface.id, surface)
      }
    }
    return Promise.all([...newest.values()].sort((a, b) => a.id.localeCompare(b.id)).map(liveTitle))
  }

  /** A page rename changes the tab. A read by version must still return the original title. */
  async function liveTitle(surface: Surface): Promise<Surface> {
    if (surface.placement !== "tab") return surface
    const document = await documents.read("tab", surfaceTabId(surface.id))
    const tab = TabSchema.safeParse(document?.body).data
    if (tab?.surfaceId !== surface.id || tab.roomId !== surface.roomId) return surface
    return { ...surface, ...PageNamingSchema.parse(tab), title: tab.title }
  }

  async function putSource(source: unknown): Promise<string> {
    const hash = digest(source)
    await host.run(
      "INSERT INTO surface_body (hash, body) VALUES (?, ?) ON CONFLICT(hash) DO NOTHING",
      hash,
      JSON.stringify(source ?? null),
    )
    return hash
  }

  async function readSource(hash: string): Promise<unknown> {
    const row = await host.get<{ body: string }>("SELECT body FROM surface_body WHERE hash = ?", hash)
    return row === undefined ? undefined : JSON.parse(row.body)
  }

  async function hydrate(surface: Surface): Promise<StoredSurface> {
    return { surface, source: await readSource(surface.sourceHash) }
  }

  /** The draft's source, when it has one; the published one when it does not (§6). */
  async function hydrateDraft(surface: Surface): Promise<StoredSurface> {
    if (surface.draft === undefined) return hydrate(surface)
    return { surface, source: await readSource(surface.draft.sourceHash) }
  }

  /** True for a document that is a version of this surface, not its draft (§6). */
  function isVersion(surfaceId: string, documentId: string): boolean {
    const prefix = `${surfaceId}@`
    return documentId.startsWith(prefix) && /^\d+$/.test(documentId.slice(prefix.length))
  }

  async function versionsOf(surfaceId: string): Promise<Surface[]> {
    const stored = await documents.list("surface")
    return stored
      .filter((document) => isVersion(surfaceId, document.id))
      .map((document) => SurfaceSchema.parse(document.body))
      .sort((a, b) => a.version - b.version)
  }

  async function latest(surfaceId: string): Promise<Surface | undefined> {
    const latest = (await versionsOf(surfaceId)).at(-1)
    return latest && liveTitle(latest)
  }

  /** The draft document, when it holds a draft; the version's own body when not (§6). */
  async function draftOf(surfaceId: string): Promise<Surface | undefined> {
    const document = await documents.read("surface", surfaceDraftId(surfaceId))
    if (document === undefined) return undefined
    const held = SurfaceSchema.parse(document.body)
    return held.draft === undefined ? undefined : liveTitle(held)
  }

  /** The unread mark a version raises on the tab that shows it (§4, §6). */
  function markOf(roomId: string, tabId: string, at: number): Unread {
    return UnreadSchema.parse({ roomId, tabId, at })
  }

  /** The documents a version writes: itself, and the tab it lives in, marked unseen (§6). */
  async function versionWrites(surface: Surface, at: number): Promise<DocumentWrite[]> {
    const writes: DocumentWrite[] = [
      { kind: "surface", id: surfaceDocumentId(surface.id, surface.version), body: surface },
    ]
    if (surface.placement === "tab") {
      const tabId = surfaceTabId(surface.id)
      if (surface.version === 1) {
        writes.push({ kind: "tab", id: tabId, body: tabOf(surface) })
      }
      writes.push({
        kind: "unread",
        id: unreadDocumentId(surface.roomId, tabId),
        body: markOf(surface.roomId, tabId, at),
      })
    }
    return writes
  }

  async function commitVersion(
    surface: Omit<Surface, "sourceHash">,
    input: SurfaceWriteInput,
  ): Promise<StoredSurface> {
    const sourceHash = await putSource(input.source)
    const stored: Surface = SurfaceSchema.parse({ ...surface, sourceHash })
    await documents.commit({ documents: await versionWrites(stored, now()) })
    return hydrate(stored)
  }

  return {
    create(input) {
      return commitVersion(
        {
          id: `surface_${randomUUID()}`,
          roomId: input.roomId,
          ownerDuckId: input.duckId,
          renderer: input.renderer,
          placement: input.placement,
          ...PageNamingSchema.parse(input),
          title: input.title?.trim() ?? "",
          version: 1,
          ...(input.frame === undefined ? {} : { frame: input.frame }),
        },
        { source: input.source },
      )
    },

    async write(surfaceId, input) {
      const current = await latest(surfaceId)
      if (current === undefined) throw new Error(`no surface "${surfaceId}" to write`)
      return commitVersion(
        {
          ...current,
          title: current.placement === "tab" ? current.title : input.title ?? current.title,
          version: current.version + 1,
        },
        input,
      )
    },

    async read(surfaceId, version) {
      if (version !== undefined) {
        const document = await documents.read("surface", surfaceDocumentId(surfaceId, version))
        return document === undefined ? undefined : hydrate(SurfaceSchema.parse(document.body))
      }
      const held = await draftOf(surfaceId)
      if (held !== undefined) return hydrateDraft(held)
      const current = await latest(surfaceId)
      return current === undefined ? undefined : hydrate(current)
    },

    async draft(conversationId, surfaceId, input) {
      const current = await latest(surfaceId)
      if (current === undefined) throw new Error(`no surface "${surfaceId}" to draft`)
      const surface = SurfaceSchema.parse({
        ...current,
        ...(current.placement === "inline" && input.title !== undefined ? { title: input.title } : {}),
        draft: { sourceHash: await putSource(input.source), at: now() },
      })
      await documents.write([{ kind: "surface", id: surfaceDraftId(surfaceId), body: surface }])
      const mine = drafted.get(conversationId) ?? new Set<string>()
      mine.add(surfaceId)
      drafted.set(conversationId, mine)
      return hydrateDraft(surface)
    },

    async promote(conversationId) {
      const mine = drafted.get(conversationId)
      if (mine === undefined) return []
      drafted.delete(conversationId)
      const at = now()
      const writes: DocumentWrite[] = []
      for (const surfaceId of mine) {
        const held = await draftOf(surfaceId)
        const published = await latest(surfaceId)
        if (held?.draft === undefined || published === undefined) continue
        const next = SurfaceSchema.parse({
          ...published,
          title: held.title,
          version: published.version + 1,
          sourceHash: held.draft.sourceHash,
        })
        writes.push(...(await versionWrites(next, at)))
        // The draft document stops claiming a draft, so a reader shows the new
        // version from the moment the result lands (§6 step 4).
        writes.push({ kind: "surface", id: surfaceDraftId(surfaceId), body: next })
      }
      return writes
    },

    /**
     * Drops the drafts one call wrote: the draft document goes back to the
     * version the room shows, so no later call in the conversation publishes
     * what a dead call built (§6 steps 2–4).
     */
    async discard(conversationId) {
      const mine = drafted.get(conversationId)
      if (mine === undefined) return
      drafted.delete(conversationId)
      const writes: DocumentWrite[] = []
      for (const surfaceId of mine) {
        const published = await latest(surfaceId)
        if (published === undefined) continue
        writes.push({ kind: "surface", id: surfaceDraftId(surfaceId), body: published })
      }
      if (writes.length > 0) await documents.write(writes)
    },

    async listTabs(roomId) {
      const tabs: CanvasTab[] = []
      for (const document of await documents.list("tab")) {
        const tab = TabSchema.parse(document.body)
        if (tab.roomId !== roomId) continue
        const surfaceId = surfaceIdOfTab(tab.id)
        const shown = await latest(surfaceId)
        if (shown === undefined) continue
        tabs.push({
          tabId: tab.id,
          title: tab.title,
          type: tabTypeOf(shown.renderer),
          renderer: tab.renderer ?? shown.renderer,
          surfaceId,
          ownerDuckId: tab.duckId ?? shown.ownerDuckId,
          version: shown.version,
        })
      }
      return tabs.sort((a, b) => a.tabId.localeCompare(b.tabId))
    },

    versions: versionsOf,

    published,
    async list(roomId) {
      return Promise.all((await published(roomId)).map(hydrate))
    },
  }
}

/**
 * The hash a source is stored under: its canonical JSON, so two writes of equal
 * data are one row and a version that changes nothing reuses its bytes (§6).
 */
export function digest(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex")
}

function canonical(value: unknown): string {
  if (value === undefined) return "null"
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const fields = entries.map(([key, field]) => `${JSON.stringify(key)}:${canonical(field)}`)
  return `{${fields.join(",")}}`
}

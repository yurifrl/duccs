import { createHash, randomUUID } from "node:crypto"

import {
  CANVAS_TAB_PREFIX,
  type DocumentWrite,
  type HostDatabase,
  type Surface,
  SurfaceSchema,
  type SurfaceRenderer,
  SurfaceRendererSchema,
  type Tab,
  TabSchema,
  type Unread,
  UnreadSchema,
} from "@duck/contracts"

import type { DocumentStore } from "../storage/documents"
import { unreadDocumentId } from "./log"

/**
 * Surfaces (§6): a versioned structure plus the bytes it points at. A version is
 * one `surface` document named `<surfaceId>@<version>`, so an older version
 * stays readable after a newer one lands; a body is stored once under the hash
 * of its bytes, so a patch that leaves a body alone writes no bytes.
 *
 * A call that builds a canvas drafts first: its progress commits write the body
 * the next version would have, on the surface's draft document, and the version
 * appears only when the call's result promotes it — so a call that dies leaves
 * the room on the version it had (§6 steps 2–4).
 *
 * A canvas is the same surface with `placement: "tab"`, and it brings the tab
 * it lives in.
 */

/** The document id of one surface version. */
export function surfaceDocumentId(surfaceId: string, version: number): string {
  return `${surfaceId}@${version}`
}

/** The prefix a canvas tab's id carries, so the surface it shows is readable back (§6). */
const CANVAS_TAB_ID_PREFIX = "tab_"

/** The tab a canvas surface owns. */
export function surfaceTabId(surfaceId: string): string {
  return `${CANVAS_TAB_ID_PREFIX}${surfaceId}`
}

/** The surface a canvas tab shows, from the tab's id (§6). */
export function surfaceIdOfTab(tabId: string): string {
  return tabId.startsWith(CANVAS_TAB_ID_PREFIX)
    ? tabId.slice(CANVAS_TAB_ID_PREFIX.length)
    : tabId
}

/** Where a surface's draft waits: no version in the id, so it never reads as one (§6). */
export function surfaceDraftId(surfaceId: string): string {
  return `${surfaceId}@draft`
}

/** The tab a canvas is drawn in, as the client lists it (§6). */
function tabOf(surface: Surface): Tab {
  return TabSchema.parse({
    id: surfaceTabId(surface.id),
    roomId: surface.roomId,
    duckId: surface.ownerDuckId,
    type: `${CANVAS_TAB_PREFIX}${surface.renderer}`,
    title: surface.title,
  })
}

/** One canvas tab with the duck that owns it and the version it shows (§6). */
export interface CanvasTab {
  tabId: string
  title: string
  type: string
  surfaceId: string
  ownerDuckId: string
  version: number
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
  now?: () => number
}

export interface SurfaceStore {
  create(input: SurfaceInput): Promise<StoredSurface>
  /** Writes version N+1, reusing any body whose bytes did not change. */
  write(surfaceId: string, input: SurfaceWriteInput): Promise<StoredSurface>
  /**
   * Writes the draft the next version would have, without publishing it (§6 step
   * 2). Progress commits call this at most once a second; the body comes back so
   * the next patch starts from it.
   */
  draft(conversationId: string, surfaceId: string, input: SurfaceWriteInput): Promise<StoredSurface>
  /**
   * The writes that publish every draft one conversation made, as version N+1
   * with its tab marked unseen (§6 step 4). The caller commits them with the
   * call's result, so a version and the part that names it land together.
   */
  promote(conversationId: string): Promise<DocumentWrite[]>
  /**
   * One version, or the current structure when `version` is left out: the draft
   * while a call builds, else the newest published version (§6).
   */
  read(surfaceId: string, version?: number): Promise<StoredSurface | undefined>
  /** Every published version of one surface, oldest first. */
  versions(surfaceId: string): Promise<Surface[]>
  /** The surfaces and canvases of one room, newest published version of each. */
  list(roomId: string): Promise<StoredSurface[]>
  /** The room's canvas tabs, with the version each one shows (§6). */
  listTabs(roomId: string): Promise<CanvasTab[]>
}

export function openSurfaceStore(options: SurfaceStoreOptions): SurfaceStore {
  const { documents, host } = options
  const now = options.now ?? Date.now
  /** The surfaces one conversation has drafted, so its result promotes only its own (§6). */
  const drafted = new Map<string, Set<string>>()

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

  /** The draft's bytes, when it has one; the published ones when it does not (§6). */
  async function hydrateDraft(surface: Surface): Promise<StoredSurface> {
    if (surface.draft === undefined) return hydrate(surface)
    const [structure, body] = await Promise.all([
      readBody(surface.draft.contentHash),
      readBody(surface.draft.bodyHash),
    ])
    return { surface, structure, body }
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
    return (await versionsOf(surfaceId)).at(-1)
  }

  /** The draft document, when it holds a draft; the version's own body when not (§6). */
  async function draftOf(surfaceId: string): Promise<Surface | undefined> {
    const document = await documents.read("surface", surfaceDraftId(surfaceId))
    if (document === undefined) return undefined
    const held = SurfaceSchema.parse(document.body)
    return held.draft === undefined ? undefined : held
  }

  /** The unread mark a version raises on the tab that shows it (§4, §6). */
  function markOf(roomId: string, tabId: string, at: number): Unread {
    return UnreadSchema.parse({ roomId, tabId, at })
  }

  /** The documents a version writes: itself, and the tab it lives in, marked unseen (§6). */
  function versionWrites(surface: Surface, at: number): DocumentWrite[] {
    const writes: DocumentWrite[] = [
      { kind: "surface", id: surfaceDocumentId(surface.id, surface.version), body: surface },
    ]
    if (surface.placement === "tab") {
      const tab = tabOf(surface)
      writes.push({ kind: "tab", id: tab.id, body: tab })
      writes.push({
        kind: "unread",
        id: unreadDocumentId(surface.roomId, tab.id),
        body: markOf(surface.roomId, tab.id, at),
      })
    }
    return writes
  }

  async function commitVersion(
    surface: Omit<Surface, "contentHash" | "bodyHash">,
    input: SurfaceWriteInput,
  ): Promise<StoredSurface> {
    const contentHash = await putBody(input.structure)
    const bodyHash = await putBody(input.body)
    const stored: Surface = SurfaceSchema.parse({ ...surface, contentHash, bodyHash })
    await documents.commit({ documents: versionWrites(stored, now()) })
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
        ...(input.title === undefined ? {} : { title: input.title }),
        draft: {
          contentHash: await putBody(input.structure),
          bodyHash: await putBody(input.body),
          at: now(),
        },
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
          contentHash: held.draft.contentHash,
          bodyHash: held.draft.bodyHash,
        })
        writes.push(...versionWrites(next, at))
        // The draft document stops claiming a draft, so a reader shows the new
        // version from the moment the result lands (§6 step 4).
        writes.push({ kind: "surface", id: surfaceDraftId(surfaceId), body: next })
      }
      return writes
    },

    async listTabs(roomId) {
      const tabs: CanvasTab[] = []
      for (const document of await documents.list("tab")) {
        const tab = TabSchema.parse(document.body)
        if (tab.roomId !== roomId || !tab.type.startsWith(CANVAS_TAB_PREFIX)) continue
        const surfaceId = surfaceIdOfTab(tab.id)
        const shown = await latest(surfaceId)
        if (shown === undefined) continue
        tabs.push({
          tabId: tab.id,
          title: tab.title,
          type: tab.type,
          surfaceId,
          ownerDuckId: tab.duckId ?? shown.ownerDuckId,
          version: shown.version,
        })
      }
      return tabs.sort((a, b) => a.tabId.localeCompare(b.tabId))
    },

    versions: versionsOf,

    async list(roomId) {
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

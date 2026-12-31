import { describe, expect, test } from "bun:test"

import { openDocumentStore } from "../storage/documents"
import { migrate } from "../storage/migrations"
import { quietLogger, scriptedEngine, testHost } from "../testing"
import { openSurfaceStore, type SurfaceStore, surfaceTabId } from "./surfaces"

/** The conversation one duck runs in one room: the scope a draft belongs to (§6). */
const CONVERSATION = "room_1#duck_1"

const ROOM = "room_1"
const DUCK = "duck_1"

async function surfaceStore(): Promise<{ surfaces: SurfaceStore; documents: ReturnType<typeof openDocumentStore> }> {
  const host = testHost()
  await migrate({ host, log: quietLogger() })
  const documents = openDocumentStore({ engine: scriptedEngine() })
  return { surfaces: openSurfaceStore({ documents, host }), documents }
}

describe("surfaces", () => {
  test("a write lands version N+1 while every older version stays readable", async () => {
    const { surfaces } = await surfaceStore()

    const first = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "json-render",
      placement: "inline",
      source: { root: "a" },
    })
    const second = await surfaces.write(first.surface.id, { source: { root: "b" } })

    expect(first.surface.version).toBe(1)
    expect(second.surface.version).toBe(2)

    const v1 = await surfaces.read(first.surface.id, 1)
    const v2 = await surfaces.read(first.surface.id, 2)
    const newest = await surfaces.read(first.surface.id)

    expect(v1?.source).toEqual({ root: "a" })
    expect(v2?.source).toEqual({ root: "b" })
    expect(newest?.surface.version).toBe(2)
    expect((await surfaces.versions(first.surface.id)).map((version) => version.version)).toEqual([
      1, 2,
    ])
  })

  test("writing the same source twice stores one copy and reuses its hash", async () => {
    const { surfaces } = await surfaceStore()

    const first = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "openui",
      placement: "inline",
      source: { rows: [1, 2, 3] },
    })
    const second = await surfaces.write(first.surface.id, { source: { rows: [1, 2, 3] } })

    expect(second.surface.sourceHash).toBe(first.surface.sourceHash)
  })

  test("a tab-placed surface owns one tab typed by its renderer, and only the newest version is listed", async () => {
    const { surfaces, documents } = await surfaceStore()

    const canvas = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "html",
      placement: "tab",
      title: "Heap vs stack",
      source: { html: "<p>hi</p>" },
    })
    await surfaces.write(canvas.surface.id, { source: { html: "<p>v2</p>" } })

    const tabs = await documents.list("tab")
    expect(tabs).toHaveLength(1)
    expect(tabs[0]?.id).toBe(surfaceTabId(canvas.surface.id))
    expect(tabs[0]?.body).toEqual({
      pinned: false,
      id: surfaceTabId(canvas.surface.id),
      roomId: ROOM,
      duckId: DUCK,
      type: "html",
      renderer: "html",
      surfaceId: canvas.surface.id,
      title: "Heap vs stack",
    })

    const listed = await surfaces.list(ROOM)
    expect(listed).toHaveLength(1)
    expect(listed[0]?.surface.version).toBe(2)
    expect(listed[0]?.source).toEqual({ html: "<p>v2</p>" })
  })

  test("each renderer's tab carries its own type, and a canvas tab says which renderer draws it", async () => {
    const { surfaces } = await surfaceStore()

    const markdown = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "markdown",
      placement: "tab",
      title: "Notes",
      source: "# hi",
    })
    const canvas = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "openui",
      placement: "tab",
      title: "Program",
      source: { program: [] },
    })

    const tabs = await surfaces.listTabs(ROOM)
    const bySurface = new Map(tabs.map((tab) => [tab.surfaceId, tab]))
    expect(bySurface.get(canvas.surface.id)).toEqual({
      tabId: surfaceTabId(canvas.surface.id),
      title: "Program",
      type: "canvas.openui",
      renderer: "openui",
      surfaceId: canvas.surface.id,
      ownerDuckId: DUCK,
      version: 1,
    })
    expect(bySurface.get(markdown.surface.id)).toEqual({
      tabId: surfaceTabId(markdown.surface.id),
      title: "Notes",
      type: "markdown",
      renderer: "markdown",
      surfaceId: markdown.surface.id,
      ownerDuckId: DUCK,
      version: 1,
    })
  })

  test("a site surface keeps the frame it was created with and stores no source", async () => {
    const { surfaces } = await surfaceStore()

    const site = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "html",
      placement: "tab",
      title: "Docs",
      source: {},
      frame: { url: "https://example.com/docs", allow: "https://example.com" },
    })

    expect(site.surface.frame).toEqual({
      url: "https://example.com/docs",
      allow: "https://example.com",
    })
    expect(site.source).toEqual({})

    // A version written after it keeps framing the same address (§6).
    const next = await surfaces.write(site.surface.id, { source: {} })
    expect(next.surface.frame?.url).toBe("https://example.com/docs")
  })

  test("an inline surface creates no tab", async () => {
    const { surfaces, documents } = await surfaceStore()

    await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "json-render",
      placement: "inline",
      source: { root: "a" },
    })

    expect(await documents.list("tab")).toEqual([])
  })

  test("a draft is what a reader sees until the call promotes it, and promotion lands one version", async () => {
    const { surfaces, documents } = await surfaceStore()
    const canvas = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "json-render",
      placement: "tab",
      source: { root: "a" },
    })

    await surfaces.draft(CONVERSATION, canvas.surface.id, { source: { root: "b" } })
    const drafting = await surfaces.read(canvas.surface.id)
    expect(drafting?.surface.version).toBe(1)
    expect(drafting?.surface.draft).toBeDefined()
    expect(drafting?.source).toEqual({ root: "b" })

    await documents.commit({ documents: await surfaces.promote(CONVERSATION) })

    const promoted = await surfaces.read(canvas.surface.id)
    expect(promoted?.surface.version).toBe(2)
    expect(promoted?.surface.draft).toBeUndefined()
    expect(promoted?.source).toEqual({ root: "b" })
    expect((await surfaces.versions(canvas.surface.id)).map((held) => held.version)).toEqual([1, 2])

    // The call promoted once, and a second settle of the same call writes nothing (§6 step 4).
    expect(await surfaces.promote(CONVERSATION)).toEqual([])
  })

  test("a discarded draft leaves the published version in place", async () => {
    const { surfaces } = await surfaceStore()
    const canvas = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "json-render",
      placement: "tab",
      source: { root: "a" },
    })

    await surfaces.draft(CONVERSATION, canvas.surface.id, { source: { root: "dead" } })
    await surfaces.discard(CONVERSATION)

    const after = await surfaces.read(canvas.surface.id)
    expect(after?.surface.version).toBe(1)
    expect(after?.surface.draft).toBeUndefined()
    expect(after?.source).toEqual({ root: "a" })
  })

  test("a new version marks the tab that shows it unseen", async () => {
    const { surfaces, documents } = await surfaceStore()
    const canvas = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "html",
      placement: "tab",
      source: { html: "<p>hi</p>" },
    })

    const unread = await documents.list("unread")
    expect(unread).toHaveLength(1)
    expect(unread[0]?.id).toBe(`${ROOM}:${surfaceTabId(canvas.surface.id)}`)
  })
})

test("a current surface follows the tab, and version reads keep the original name and producer", async () => {
  const { documents, surfaces } = await surfaceStore()
  const { surface } = await surfaces.create({
    roomId: ROOM, duckId: DUCK, renderer: "html", placement: "tab", producerId: "website",
    title: "site", titleOrigin: "grant", source: { html: "first" },
  })
  const [tab] = await documents.list("tab")
  expect(tab.body).toMatchObject({ producerId: "website", titleOrigin: "grant", pinned: false })
  await documents.write([{ kind: "tab", id: tab.id, body: { ...(tab.body as object), title: "mine", titleOrigin: "explicit" } }])
  expect((await surfaces.read(surface.id))?.surface.title).toBe("mine")
  const next = await surfaces.write(surface.id, { source: { html: "second" }, title: "ignored" })
  expect(next.surface).toMatchObject({ title: "mine", titleOrigin: "explicit", producerId: "website" })
  expect((await surfaces.read(surface.id, 1))?.surface).toEqual(surface)
  expect((await surfaces.listTabs(ROOM))[0].title).toBe("mine")
})

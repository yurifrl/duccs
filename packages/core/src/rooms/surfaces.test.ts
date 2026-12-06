import { describe, expect, test } from "bun:test"

import type { SurfacePort } from "@duck/contracts"

import { openDocumentStore } from "../storage/documents"
import { migrate } from "../storage/migrations"
import { quietLogger, scriptedEngine, testHost } from "../testing"
import { openSurfaceStore, surfaceTabId } from "./surfaces"

/** The conversation one duck runs in one room: the scope a draft belongs to (§6). */
const CONVERSATION = "room_1#duck_1"

const ROOM = "room_1"
const DUCK = "duck_1"

async function surfaceStore(): Promise<{ surfaces: SurfacePort; documents: ReturnType<typeof openDocumentStore> }> {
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
      structure: { root: "a" },
      body: { value: 1 },
    })
    const second = await surfaces.write(first.surface.id, {
      structure: { root: "b" },
      body: { value: 2 },
    })

    expect(first.surface.version).toBe(1)
    expect(second.surface.version).toBe(2)

    const v1 = await surfaces.read(first.surface.id, 1)
    const v2 = await surfaces.read(first.surface.id, 2)
    const newest = await surfaces.read(first.surface.id)

    expect(v1?.structure).toEqual({ root: "a" })
    expect(v1?.body).toEqual({ value: 1 })
    expect(v2?.structure).toEqual({ root: "b" })
    expect(v2?.body).toEqual({ value: 2 })
    expect(newest?.surface.version).toBe(2)
    expect((await surfaces.versions(first.surface.id)).map((version) => version.version)).toEqual([
      1, 2,
    ])
  })

  test("storing the same body twice writes one copy and reuses its hash", async () => {
    const { surfaces } = await surfaceStore()

    const first = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "openui",
      placement: "inline",
      structure: { root: "a" },
      body: { rows: [1, 2, 3] },
    })
    const second = await surfaces.write(first.surface.id, {
      structure: { root: "b" },
      body: { rows: [1, 2, 3] },
    })

    expect(second.surface.bodyHash).toBe(first.surface.bodyHash)
    expect(second.surface.contentHash).not.toBe(first.surface.contentHash)
  })

  test("a tab-placed surface owns one tab in the room, and only the newest version is listed", async () => {
    const { surfaces, documents } = await surfaceStore()

    const canvas = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "html",
      placement: "tab",
      title: "Heap vs stack",
      structure: { html: "<p>hi</p>" },
      body: {},
    })
    await surfaces.write(canvas.surface.id, { structure: { html: "<p>v2</p>" }, body: {} })

    const tabs = await documents.list("tab")
    expect(tabs).toHaveLength(1)
    expect(tabs[0]?.id).toBe(surfaceTabId(canvas.surface.id))
    expect(tabs[0]?.body).toEqual({
      id: surfaceTabId(canvas.surface.id),
      roomId: ROOM,
      duckId: DUCK,
      type: "canvas.html",
      title: "Heap vs stack",
    })

    const listed = await surfaces.list(ROOM)
    expect(listed).toHaveLength(1)
    expect(listed[0]?.surface.version).toBe(2)
    expect(listed[0]?.structure).toEqual({ html: "<p>v2</p>" })
  })

  test("an inline surface creates no tab", async () => {
    const { surfaces, documents } = await surfaceStore()

    await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "json-render",
      placement: "inline",
      structure: { root: "a" },
      body: {},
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
      structure: { root: "a" },
      body: { value: 1 },
    })

    await surfaces.draft(CONVERSATION, canvas.surface.id, {
      structure: { root: "b" },
      body: { value: 2 },
    })
    const drafting = await surfaces.read(canvas.surface.id)
    expect(drafting?.surface.version).toBe(1)
    expect(drafting?.surface.draft).toBeDefined()
    expect(drafting?.structure).toEqual({ root: "b" })
    expect(drafting?.body).toEqual({ value: 2 })

    await documents.commit({ documents: await surfaces.promote(CONVERSATION) })

    const promoted = await surfaces.read(canvas.surface.id)
    expect(promoted?.surface.version).toBe(2)
    expect(promoted?.surface.draft).toBeUndefined()
    expect(promoted?.structure).toEqual({ root: "b" })
    expect((await surfaces.versions(canvas.surface.id)).map((held) => held.version)).toEqual([1, 2])

    // The call promoted once, and a second settle of the same call writes nothing (§6 step 4).
    expect(await surfaces.promote(CONVERSATION)).toEqual([])
  })

  test("a new version marks the tab that shows it unseen", async () => {
    const { surfaces, documents } = await surfaceStore()
    const canvas = await surfaces.create({
      roomId: ROOM,
      duckId: DUCK,
      renderer: "html",
      placement: "tab",
      structure: { html: "<p>hi</p>" },
      body: {},
    })

    const unread = await documents.list("unread")
    expect(unread).toHaveLength(1)
    expect(unread[0]?.id).toBe(`${ROOM}:${surfaceTabId(canvas.surface.id)}`)
  })
})

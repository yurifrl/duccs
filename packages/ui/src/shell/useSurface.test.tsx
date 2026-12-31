import { describe, expect, test } from "bun:test"
import { act, type ReactNode } from "react"
import { renderToString } from "react-dom/server"
import type { PluginView, Surface, SurfaceReadReply } from "@duck/contracts"

import { FindSurfaceFn, RequestFn, useSurface, useSurfaceRead } from "./useSurface"

/** A mocked request that returns the given surface as its version history. */
function fakeRequest(versions: Surface[]): RequestFn {
  return ((..._args: unknown[]) =>
    Promise.resolve({
      ok: true,
      payload: { versions },
    })) as unknown as RequestFn
}

function render(node: ReactNode): string {
  return renderToString(node)
}

describe("useSurface", () => {
  test("returns undefined surface when surfaceId is undefined", () => {
    const findSurface: FindSurfaceFn = () => undefined
    const request = fakeRequest([])

    const html = render(
      <SurfaceConsumer
        findSurface={findSurface}
        request={request}
        surfaceId={undefined}
      />,
    )

    // React SSR inserts HTML comment separators between adjacent text nodes.
    // Check for the individual key words.
    expect(html).toContain("empty")
    expect(html).toContain("false")
    expect(html).toContain("0")
  })

  test("returns a known surface from the store synchronously", () => {
    const surface: Surface = {
      id: "surf-1",
      roomId: "room-1",
      ownerDuckId: "duck-a",
      renderer: "json-render",
      placement: "tab",
      title: "test surface",
      version: 2,
      sourceHash: "abc123",
    }
    const findSurface: FindSurfaceFn = (id) => (id === "surf-1" ? surface : undefined)
    const request = fakeRequest([])

    const html = render(
      <SurfaceConsumer
        findSurface={findSurface}
        request={request}
        surfaceId="surf-1"
      />,
    )

    expect(html).toContain("test surface")
    expect(html).toContain("0")
  })
})

test("an exact read survives new drafts and refuses stale, foreign and unpublished replies", async () => {
  const { GlobalRegistrator } = await import("@happy-dom/global-registrator")
  await GlobalRegistrator.register()
  const { createRoot } = await import("react-dom/client")
  const container = document.createElement("div")
  const root = createRoot(container)
  const published: Surface = {
    id: "chart", roomId: "one", renderer: "json-render", ownerDuckId: "duck",
    placement: "tab", title: "original", sourceHash: "a", version: 1,
  }
  const newer = { ...published, title: "newer", version: 2, sourceHash: "b" }
  const draft = { ...newer, draft: { sourceHash: "c", at: 1 } }
  const reads: unknown[] = []
  const pending: Array<(reply: SurfaceReadReply) => void> = []
  const send = ((command: string, payload: unknown) => {
    reads.push([command, payload])
    return new Promise<SurfaceReadReply>((resolve) => pending.push(resolve))
  }) as PluginView["send"]
  function Render({ member, version }: { member?: Surface; version: number }) {
    const { reply, error } = useSurfaceRead(send, member, version)
    return <span>{reply?.surface.title ?? error ?? "pending"}</span>
  }
  const show = (member: Surface | undefined, version: number) =>
    act(async () => root.render(<Render member={member} version={version} />))
  const answer = (index: number, surface: Surface) =>
    act(async () => pending[index]!({ surface, source: {}, elementIds: [] }))
  try {
    await show(undefined, 1)
    expect(reads).toHaveLength(0)
    await show(newer, 1)
    await answer(0, published)
    await show(draft, 1)
    expect(container.textContent).toBe("original")
    expect(reads).toEqual([["surface.read", { surfaceId: "chart", version: 1 }]])
    await show(newer, 2)
    expect(container.textContent).toBe("pending")
    await show(newer, 1)
    await answer(2, { ...published, roomId: "foreign" })
    await answer(1, newer)
    expect(container.textContent).toContain("unavailable")
    await show(newer, 2)
    await answer(3, draft)
    expect(container.textContent).toContain("unavailable")
    await show(newer, 1)
    await answer(4, newer)
    expect(container.textContent).toContain("unavailable")
  } finally {
    await act(async () => root.unmount())
    await GlobalRegistrator.unregister()
  }
})

function SurfaceConsumer({
  findSurface,
  request,
  surfaceId,
}: {
  findSurface: FindSurfaceFn
  request: RequestFn
  surfaceId: string | undefined
}) {
  const { surface, versions, loading } = useSurface(findSurface, request, surfaceId)
  return (
    <div>
      <span>surface:{surface?.title ?? "empty"}</span>
      <span>loading:{String(loading)}</span>
      <span>versions:{versions.length}</span>
    </div>
  )
}
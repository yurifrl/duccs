import { describe, expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString } from "react-dom/server"
import type { Surface } from "@duck/contracts"

import { FindSurfaceFn, RequestFn, useSurface } from "./useSurface"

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
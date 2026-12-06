import { describe, expect, test } from "bun:test"

import {
  SurfaceActionOutcomeSchema,
  SurfaceActionSchema,
  SurfaceCommentSchema,
  SurfaceSchema,
  type Surface,
  type SurfaceAction,
} from "../src/surface"

describe("Surface", () => {
  test("accepts a versioned tab surface", () => {
    const surface: Surface = {
      id: "s1",
      roomId: "r1",
      ownerDuckId: "duck-1",
      renderer: "json-render",
      placement: "tab",
      title: "Architecture",
      version: 3,
      contentHash: "abc",
      bodyHash: "def",
    }
    expect(SurfaceSchema.parse(surface)).toEqual(surface)
  })

  test("rejects an unknown renderer", () => {
    expect(() =>
      SurfaceSchema.parse({
        id: "s1",
        roomId: "r1",
        ownerDuckId: "duck-1",
        renderer: "svg",
        placement: "tab",
        title: "x",
        version: 0,
        contentHash: "a",
        bodyHash: "b",
      }),
    ).toThrow()
  })
})

describe("bridge messages", () => {
  test("parses an action", () => {
    const action: SurfaceAction = {
      surfaceId: "s1",
      version: 2,
      elementId: "b1",
      name: "advance",
      params: { by: 1 },
    }
    expect(SurfaceActionSchema.parse(action)).toEqual(action)
  })

  test("rejects an empty comment", () => {
    expect(() =>
      SurfaceCommentSchema.parse({ surfaceId: "s1", version: 1, elementId: "b1", text: "" }),
    ).toThrow()
  })
})

describe("SurfaceActionOutcome", () => {
  test("parses each route", () => {
    expect(SurfaceActionOutcomeSchema.parse({ kind: "handled", version: 4 })).toEqual({
      kind: "handled",
      version: 4,
    })
    expect(SurfaceActionOutcomeSchema.parse({ kind: "answer", value: true })).toEqual({
      kind: "answer",
      value: true,
    })
    expect(SurfaceActionOutcomeSchema.parse({ kind: "wake", duckId: "d1", input: "go" })).toEqual({
      kind: "wake",
      duckId: "d1",
      input: "go",
    })
    expect(SurfaceActionOutcomeSchema.parse({ kind: "unhandled" })).toEqual({ kind: "unhandled" })
  })

  test("rejects an unknown route", () => {
    expect(() => SurfaceActionOutcomeSchema.parse({ kind: "ignore" })).toThrow()
  })
})

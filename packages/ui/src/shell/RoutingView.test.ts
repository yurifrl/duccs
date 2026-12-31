import { describe, expect, test } from "bun:test"
import type { DebugRoute, DebugRouteStep } from "@duck/contracts"

import { layoutOf } from "./RoutingView"

const step = (id: string, causedBy?: string): DebugRouteStep => ({
  id, duckId: id, duckName: id, cause: causedBy ? "channel" : "person", why: "x", state: "ok",
  ...(causedBy ? { causedBy } : {}),
})
const route = (steps: DebugRouteStep[]): DebugRoute => ({
  eventId: "e", roomId: "r", roomName: "Hall", at: 1, text: "hi", steps,
})

describe("where the routing graph puts each step", () => {
  test("a step sits one column right of the step that handed it the message", () => {
    const { columns } = layoutOf(route([step("channel"), step("html", "channel"), step("canvas", "channel")]))

    expect(columns.map((column) => column.map((item) => item.id))).toEqual([["channel"], ["html", "canvas"]])
  })

  test("ducks the person reached directly share the first column", () => {
    const { columns } = layoutOf(route([step("one"), step("two")]))

    expect(columns.map((column) => column.map((item) => item.id))).toEqual([["one", "two"]])
  })

  test("a step whose cause is not in the picture, or that names itself, still gets a place", () => {
    const { columns, depth } = layoutOf(route([step("lost", "gone"), step("loop", "loop")]))

    expect(columns.flat().map((item) => item.id).sort()).toEqual(["loop", "lost"])
    expect([...depth.values()]).toEqual([1, 1])
  })
})

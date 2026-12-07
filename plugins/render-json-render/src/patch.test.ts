import { describe, expect, test } from "bun:test"

import type { RendererPatch } from "@duck/contracts"

import { CANVAS_SPEC } from "./fixtures"
import { PatchInputSchema, applyPatch } from "./patch"
import { SpecSchema, type JsonSpec } from "./spec"

/** The first line a patch was refused with; a test that expected a refusal reads it. */
function refusal(source: unknown, patch: unknown): string {
  const result = applyPatch(source, patch)
  if (result.errors.length > 0) return result.errors.join("\n")
  throw new Error(`the patch was accepted: ${JSON.stringify(patch)}`)
}

/** The source a patch answers, which the caller knows it accepted. */
function accepted(source: unknown, patch: unknown): JsonSpec {
  const result: RendererPatch = applyPatch(source, patch)
  if (result.errors.length > 0) throw new Error(result.errors.join("\n"))
  return SpecSchema.parse(result.source)
}

describe("a canvas patch", () => {
  test("replaces one prop and leaves every other element as it was", () => {
    const patched = accepted(CANVAS_SPEC, [
      { op: "replace", path: "/elements/release/props/title", value: "Release 2.5" },
    ])
    expect(patched.elements.release?.props).toEqual({ title: "Release 2.5", children: ["pair"] })
    expect(patched.elements.numbers).toEqual(CANVAS_SPEC.elements.numbers)
    expect(patched.root).toBe("brief")
  })

  test("does not touch the source it was given, so the version on screen stays readable", () => {
    // The patch writes in place, so without the clone the source the room is
    // still showing would grow under it.
    accepted(CANVAS_SPEC, [
      { op: "add", path: "/elements/snippet/props/lines/1", value: "bun run lint" },
    ])
    expect(CANVAS_SPEC.elements.snippet?.props).toEqual({
      lang: "bash",
      lines: ["bun test plugins/render-json-render"],
    })
  })

  test("grows a canvas: the element first, then the container that draws it", () => {
    const added = accepted(CANVAS_SPEC, [
      {
        op: "add",
        path: "/elements/note",
        value: { type: "text", props: { text: "Hotfix in 2.5.1." } },
      },
    ])
    expect(Object.keys(added.elements)).toContain("note")

    const attached = accepted(added, [
      {
        op: "replace",
        path: "/elements/pair/props/children",
        value: ["numbers", "snippet", "note"],
      },
    ])
    expect(attached.elements.pair?.props).toEqual({
      weights: [1, 2],
      children: ["numbers", "snippet", "note"],
    })
  })

  test("applies the operations of one call in order", () => {
    const patched = accepted(CANVAS_SPEC, [
      { op: "add", path: "/elements/note", value: { type: "text", props: { text: "…" } } },
      {
        op: "replace",
        path: "/elements/pair/props/children",
        value: ["numbers", "snippet", "note"],
      },
      { op: "replace", path: "/elements/note/props/text", value: "Hotfix in 2.5.1." },
    ])
    expect(patched.elements.note?.props).toEqual({ text: "Hotfix in 2.5.1." })
  })

  test("removes an element once nothing names it any more", () => {
    const detached = accepted(CANVAS_SPEC, [
      { op: "replace", path: "/elements/pair/props/children", value: ["numbers"] },
    ])
    const removed = accepted(detached, [{ op: "remove", path: "/elements/snippet" }])
    expect(Object.keys(removed.elements)).toEqual(["brief", "release", "pair", "numbers"])
  })

  test("refuses a path where there is nothing, instead of writing an element there", () => {
    expect(refusal(CANVAS_SPEC, [{ op: "replace", path: "/elements/ghost/props", value: {} }]))
      .toContain("there is nothing at /elements/ghost/props to replace")
    expect(refusal(CANVAS_SPEC, [{ op: "remove", path: "/elements/ghost" }]))
      .toContain("there is nothing at /elements/ghost to remove")
  })

  test("refuses a patch that would leave the canvas invalid", () => {
    expect(
      refusal(CANVAS_SPEC, [{ op: "replace", path: "/elements/release/type", value: "stats" }]),
    ).toContain("items")
    expect(refusal(CANVAS_SPEC, [{ op: "remove", path: "/elements/snippet/props/lines" }]))
      .toContain("lines")
  })

  test("refuses a container that names an element the canvas does not declare", () => {
    expect(
      refusal(CANVAS_SPEC, [
        { op: "replace", path: "/elements/pair/props/children", value: ["numbers", "ghost"] },
      ]),
    ).toContain('names "ghost", which the canvas does not declare')
  })

  test("refuses the operations that cannot be an edit", () => {
    expect(refusal(CANVAS_SPEC, [{ op: "move", path: "/elements/pair", from: "/elements/release" }]))
      .toContain('"move" is not an edit')
    expect(
      refusal(CANVAS_SPEC, [{ op: "copy", path: "/elements/pair", from: "/elements/release" }]),
    ).toContain('"copy" is not an edit')
  })

  test("refuses an input that is not a list of operations", () => {
    expect(refusal(CANVAS_SPEC, "replace the title")).toContain("expected array")
    expect(refusal(CANVAS_SPEC, [])).toContain("Too small")
    expect(refusal(CANVAS_SPEC, [{ op: "replace" }])).toContain("path")
    expect(refusal(CANVAS_SPEC, [{ op: "replace", path: "elements/release" }])).toContain(
      "JSON Pointer",
    )
  })

  test("the input schema accepts operations and nothing else", () => {
    expect(PatchInputSchema.safeParse([{ op: "remove", path: "/elements/note" }]).success).toBe(true)
    expect(PatchInputSchema.safeParse('{"op":"remove","path":"/elements/note"}').success).toBe(false)
    expect(PatchInputSchema.safeParse([]).success).toBe(false)
  })
})

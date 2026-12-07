import { applySpecPatch, getByPath, type Spec } from "@json-render/core"
import type { RendererPatch } from "@duck/contracts"
import { z } from "zod"

import { SpecSchema } from "./spec"

/**
 * One edit to a canvas, in this renderer's own language (§5, §6): an array of
 * RFC 6902 JSON Patch operations, applied in order with json-render's own
 * `applySpecPatch`. A duck names the element it edits by pointer —
 * `/elements/<id>/props/title` — and several operations are one call.
 */

/** A JSON Pointer (RFC 6901), the only addressing a patch may use. */
const POINTER = /^(?:\/(?:[^~/]|~0|~1)*)*$/

const PointerSchema = z
  .string()
  .regex(POINTER, "a JSON Pointer, such as /elements/<id>/props/title")

export const JsonPatchSchema = z
  .strictObject({
    // Only the four operations json-render applies: `move` and `copy` are in
    // RFC 6902 but its patch path has no case for them, so a duck that sent one
    // would get no change and no reason.
    op: z.enum(["add", "remove", "replace", "test"], {
      error: (issue) =>
        `${JSON.stringify(issue.input)} is not an edit; a patch is add, remove, replace or test`,
    }),
    path: PointerSchema,
    value: z.unknown().optional(),
  })
  .superRefine((op, ctx) => {
    const carriesValue = op.op === "add" || op.op === "replace" || op.op === "test"
    if (carriesValue && op.value === undefined) {
      ctx.addIssue({ code: "custom", path: ["value"], message: `"${op.op}" needs a value` })
    }
  })

/** What `canvas_patch` carries: one or more operations, applied in order. */
export const PatchInputSchema = z.array(JsonPatchSchema).min(1)

/** The one line an issue is refused with, addressed by its path inside the value. */
function linesOf(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): string[] {
  return issues.map((issue) => {
    const at = issue.path.join("/")
    return at === "" ? issue.message : `/${at}: ${issue.message}`
  })
}

/**
 * Applies one patch and answers the source it produced, or why it refused
 * (§6). It never throws: a patch that leaves the canvas invalid is a result the
 * duck reads and fixes, and the canvas keeps the version it had.
 */
export function applyPatch(source: unknown, input: unknown): RendererPatch {
  const patch = PatchInputSchema.safeParse(input)
  if (!patch.success) return { errors: linesOf(patch.error.issues) }

  const held = SpecSchema.safeParse(source)
  if (!held.success) {
    return {
      errors: linesOf(held.error.issues).map((line) => `the canvas itself is invalid at ${line}`),
    }
  }

  // `applySpecPatch` mutates what it is handed and reads only `root` and
  // `elements`; the catalog's props are wider than json-render's own `Spec`
  // type, so one named cast bridges the two vocabularies and the patched value
  // is validated below either way.
  const draft: Spec = structuredClone(held.data) as Spec

  try {
    for (const op of patch.data) {
      // `applySpecPatch` creates what `replace` names and ignores a `remove` of
      // nothing, so the target is checked here: an edit the duck meant for an
      // element that is gone is refused, never a silent no-op.
      const needsTarget = op.op === "replace" || op.op === "remove"
      if (needsTarget && getByPath(draft, op.path) === undefined) {
        return { errors: [`there is nothing at ${op.path} to ${op.op}`] }
      }
      applySpecPatch(draft, op)
    }
  } catch (cause) {
    return { errors: [cause instanceof Error ? cause.message : String(cause)] }
  }

  const patched = SpecSchema.safeParse(draft)
  if (!patched.success) return { errors: linesOf(patched.error.issues) }
  return { source: patched.data, errors: [] }
}

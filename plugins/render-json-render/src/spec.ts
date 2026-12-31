import { CATALOG_DRAWABLE_NAMES, CATALOG_PROPS_SCHEMAS, isCatalogLayout } from "@duck/contracts"
import { z } from "zod"

/**
 * The source a json-render canvas holds (§6): json-render's flat spec — one
 * root id and one entry per element, addressed by id. `type` names a catalog
 * component or one of its layout containers, and `props` is that type's own
 * schema, so a duck cannot draw what the catalog does not declare.
 *
 * A layout carries the ids of what it arranges in its `props.children`, in
 * order; a leaf carries none. One element is declared once and drawn once, so
 * the tree stays a tree. An element added before it is attached is allowed and
 * simply not drawn yet, which is what makes an incremental patch possible.
 */

/** What a click on an element reports: the action, its params, and the element (§6). */
export const ClickSchema = z.object({
  action: z.string().min(1),
  params: z.unknown().optional(),
})

/** A click's `params` is always an object on the wire. */
export function paramsOf(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {}
  return { ...value }
}

const ElementSchema = z
  .object({
    type: z.enum(CATALOG_DRAWABLE_NAMES, {
      error: (issue) =>
        `${JSON.stringify(issue.input)} is not one the catalog declares and this canvas draws`,
    }),
    props: z.unknown(),
    /** The one binding the source has; there is no other event (§6). */
    on: z.strictObject({ click: ClickSchema }).optional(),
  })
  .superRefine((element, ctx) => {
    const schema = CATALOG_PROPS_SCHEMAS[element.type]
    const props = schema.safeParse(element.props)
    if (props.success) return
    for (const issue of props.error.issues) {
      ctx.addIssue({
        code: "custom",
        path: ["props", ...issue.path],
        message: issue.message,
      })
    }
  })

export const SpecSchema = z
  .object({
    root: z.string().min(1),
    elements: z.record(z.string().min(1), ElementSchema),
  })
  .superRefine((spec, ctx) => {
    if (spec.elements[spec.root] === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["root"],
        message: `names "${spec.root}", which the canvas does not declare`,
      })
    }
    // The root is drawn by the tab itself, so it belongs to no other container.
    const drawnBy = new Map<string, string>([[spec.root, "the tab"]])
    for (const [id, element] of Object.entries(spec.elements)) {
      if (!isCatalogLayout(element.type)) continue
      const { props } = element
      if (props === null || typeof props !== "object" || !("children" in props)) continue
      const { children } = props
      if (!Array.isArray(children)) continue
      for (const child of children) {
        if (typeof child !== "string") continue
        if (spec.elements[child] === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["elements", id, "props", "children"],
            message: `"${id}" names "${child}", which the canvas does not declare`,
          })
          continue
        }
        const other = drawnBy.get(child)
        if (other !== undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["elements", id, "props", "children"],
            message: `"${child}" is already drawn by "${other}"; an element is drawn once`,
          })
          continue
        }
        drawnBy.set(child, id)
      }
    }
  })

export type JsonSpec = z.infer<typeof SpecSchema>
export type JsonElement = z.infer<typeof ElementSchema>

/** Every way the source is not a canvas, one line each, addressed by its path. */
export function sourceErrors(source: unknown): string[] {
  const parsed = SpecSchema.safeParse(source)
  if (parsed.success) return []
  return parsed.error.issues.map((issue) => {
    const at = issue.path.join("/")
    return at === "" ? issue.message : `/${at}: ${issue.message}`
  })
}

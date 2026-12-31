import {
  CATALOG_LAYOUT_SCHEMAS,
  catalogPart,
  isCatalogLayout,
  type SurfaceAlternative,
} from "@duck/contracts"
import { z } from "zod"
import { SpecSchema } from "./spec"

// Publication checks every element together. On read, decode each reachable
// element independently so one incompatible child cannot hide its siblings.
const { root, elements } = SpecSchema.shape
const readableSpec = z.object({ root, elements: z.record(elements.keyType, z.unknown()) })

export const jsonRenderView: SurfaceAlternative = {
  renderer: "json-render",
  visit(source, visitor) {
    const parsed = readableSpec.safeParse(source)
    if (!parsed.success) return visitor.unavailable("root")
    const spec = parsed.data
    const drawn = new Set<string>()
    function draw(id: string) {
      if (drawn.has(id)) return visitor.unavailable(id)
      drawn.add(id)
      const element = elements.valueType.safeParse(spec.elements[id])
      if (!element.success) return visitor.unavailable(id)
      const { type, props } = element.data
      if (!isCatalogLayout(type)) return visitor.leaf(id, catalogPart(type, props))
      const layout = CATALOG_LAYOUT_SCHEMAS[type].parse(props)
      visitor.layout(id, type, layout, () => layout.children.forEach(draw))
    }
    draw(spec.root)
  },
}

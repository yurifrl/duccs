import {
  CATALOG_LAYOUT_SCHEMAS,
  isCatalogLayout,
  type SurfaceAlternative,
} from "@duck/contracts"
import { isElementNode, type ParseResult } from "@openuidev/lang-core"
import { parseProgram } from "./core"
import { catalogName, CONTAINER, openuiPart, ROOT_STATEMENT } from "./library"

type Element = NonNullable<ParseResult["root"]>

// OpenUI resolves named statements to nested elements. An inline child has
// only a component id. It still needs an address for local disclosure state.
function elementId(element: Element): string {
  return element.statementId ?? element.componentId ?? ""
}

export const openuiView: SurfaceAlternative = {
  renderer: "openui",
  visit(source, visitor) {
    if (typeof source !== "string") return visitor.unavailable(ROOT_STATEMENT)
    let result: ParseResult
    try {
      result = parseProgram(source)
    } catch {
      return visitor.unavailable(ROOT_STATEMENT)
    }
    const { root, meta } = result
    if (!root || root.typeName !== CONTAINER || meta.incomplete) return visitor.unavailable(ROOT_STATEMENT)

    function draw(element: Element) {
      const id = elementId(element)
      const name = catalogName(element.typeName)
      if (!id || !name || element.partial) return visitor.unavailable(id || ROOT_STATEMENT)
      const { props } = element
      if (!isCatalogLayout(name)) {
        let part
        try {
          part = openuiPart(name, props)
        } catch {
          return visitor.unavailable(id)
        }
        return visitor.leaf(id, part)
      }
      if (!Array.isArray(props.children)) return visitor.unavailable(id)
      const children = props.children.filter(isElementNode)
      const layout = CATALOG_LAYOUT_SCHEMAS[name].safeParse({ ...props, children: children.map(elementId) })
      if (!layout.success) return visitor.unavailable(id)
      visitor.layout(id, name, layout.data, () => children.forEach(draw))
    }
    draw(root)
    // The parser drops invalid elements. Signal a compatibility failure without
    // copying its diagnostics, which can include source or private values.
    if (meta.unresolved.length || meta.errors.some((error) => error.severity !== "warning")) {
      visitor.unavailable(ROOT_STATEMENT)
    }
  },
}

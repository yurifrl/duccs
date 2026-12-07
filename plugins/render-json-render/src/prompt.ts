import {
  CATALOG_COMPONENT_DESCRIPTIONS,
  CATALOG_DRAWABLE_NAMES,
  CATALOG_PROPS_SCHEMAS,
  type CatalogDrawableName,
  isCatalogLayout,
} from "@duck/contracts"
import { z } from "zod"

/**
 * The prompt section for `json-render` canvases (§5, §6): what a canvas is, the
 * element shape, the patch language, and every type with its props.
 *
 * The types, their one-line meaning and their props are not written here. They
 * are read from the catalog and through zod's JSON Schema output, so a type the
 * catalog gains appears in the prompt with the props it actually validates, and
 * a prop a block stops taking leaves it. Only the grammar — element shape, patch
 * operations, and how to fill a canvas — is text.
 */

type JsonSchemaNode = {
  type?: string
  const?: unknown
  enum?: unknown[]
  properties?: Record<string, JsonSchemaNode>
  required?: string[]
  items?: JsonSchemaNode
  oneOf?: JsonSchemaNode[]
  anyOf?: JsonSchemaNode[]
  $ref?: string
  $defs?: Record<string, JsonSchemaNode>
}

/** How deep a props shape is spelled out; deeper is one `…`, not a wall of text. */
const MAX_DEPTH = 3

function shape(node: JsonSchemaNode, defs: Record<string, JsonSchemaNode>, depth: number): string {
  if (node.$ref !== undefined) {
    const target = defs[node.$ref.replace("#/$defs/", "")]
    return target === undefined ? "…" : shape(target, defs, depth)
  }
  if (node.const !== undefined) return JSON.stringify(node.const)
  if (node.enum !== undefined) return node.enum.map((value) => JSON.stringify(value)).join(" | ")
  const branch = node.oneOf ?? node.anyOf
  if (branch !== undefined) {
    return depth >= MAX_DEPTH
      ? "…"
      : branch.map((option) => shape(option, defs, depth + 1)).join(" | ")
  }
  if (node.type === "array") {
    return `${node.items === undefined ? "any" : shape(node.items, defs, depth + 1)}[]`
  }
  if (node.type === "object") {
    if (node.properties === undefined) return "object"
    if (depth >= MAX_DEPTH) return "…"
    const required = new Set(node.required ?? [])
    const entries = Object.entries(node.properties).map(
      ([key, child]) => `${key}${required.has(key) ? "" : "?"}: ${shape(child, defs, depth + 1)}`,
    )
    return `{ ${entries.join(", ")} }`
  }
  if (node.type === "integer") return "int"
  return node.type ?? "any"
}

function propsOf(name: CatalogDrawableName): string {
  const json = z.toJSONSchema(CATALOG_PROPS_SCHEMAS[name], {
    io: "input",
    unrepresentable: "any",
    cycles: "ref",
  }) as JsonSchemaNode
  return shape(json, json.$defs ?? {}, 0)
}

function lineOf(name: CatalogDrawableName): string {
  const kind = isCatalogLayout(name) ? "container" : "leaf"
  return `${name} (${kind}) — ${CATALOG_COMPONENT_DESCRIPTIONS[name]}: ${propsOf(name)}`
}

const GRAMMAR = `A canvas is a live panel you own: one element tree, drawn by one renderer, edited in place instead of posting a second canvas.

STRUCTURE
{"root":"brief","elements":{"brief":{"type":"band","props":{"tone":"accent","children":["release"]}},"release":{"type":"section","props":{"title":"Release 2.4","children":["pair"]}},"pair":{"type":"columns","props":{"weights":[1,2],"children":["numbers","snippet"]}},"numbers":{"type":"stats","props":{"items":[{"label":"p99","value":"180 ms"}]}},"snippet":{"type":"code","props":{"lang":"bash","lines":["bun test"]}}}}
- That example is the whole shape: a band over a section that puts a figure beside code, the figure one third of the width and the code two. \`root\` names the element the canvas starts at.
- \`type\` is one name from COMPONENTS and \`props\` are exactly that type's props. An extra or a missing prop is refused.
- A container carries \`children\`: the ids of the elements it draws, in order. A leaf carries none — its content is its props.
- Every id a \`children\` list names must exist, and an element is named by one container only, so what is drawn is a tree.
- \`on.click\` makes an element pressable: {"click":{"action":"<name>","params":{...}}}. A click reports the action, its params and the element id to the room.

PATCHES
An edit is one JSON Patch array applied to the source, in order:
[{"op":"replace","path":"/elements/snippet/props/lines/0","value":"bun test plugins/render-json-render"}]
[{"op":"add","path":"/elements/note","value":{"type":"text","props":{"text":"Hotfix in 2.4.1."}}},{"op":"add","path":"/elements/release/props/children/-","value":"note"}]
- Paths are JSON Pointers into the source: \`/elements/<id>\`, then \`/props/<prop>\`, then an index or \`-\` for the end of an array.
- Only \`add\`, \`replace\`, \`remove\`, \`move\`, \`copy\` and \`test\`; \`add\`, \`replace\` and \`test\` need a \`value\`.
- To grow a canvas, add the element and add its id to a container's \`children\` in the same array, in that order.
- A patch that leaves the canvas invalid is refused whole and the canvas keeps its last version, so send the edits that belong together and one thing at a time.

RULES
- One canvas, one answer: put the conclusion in the first element and let the rest support it.
- Fill props from the work itself. Never invent sample data.
- Several small elements read better than one dense one; use a container's \`children\` for the order, \`columns\` for things read side by side, \`row\` for things on one line.
- The structure is data only. There is no state model, no repeat and no visibility condition; a canvas that needs them is a different canvas.
- Keep element ids stable across edits: the same id is what a comment and a click stay attached to.`

export const JSON_RENDER_PROMPT = `${GRAMMAR}
COMPONENTS
${CATALOG_DRAWABLE_NAMES.map(lineOf).join("\n")}`

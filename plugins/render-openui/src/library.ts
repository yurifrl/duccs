import {
  CATALOG_COMPONENT_DESCRIPTIONS,
  CATALOG_DRAWABLE_NAMES,
  CATALOG_PROPS_SCHEMAS,
  catalogPart,
  isCatalogLayout,
  type CatalogBlock,
  type CatalogComponentName,
  type CatalogDrawableName,
} from "@duck/contracts"
import {
  createLibrary,
  defineComponent,
  type DefinedComponent,
  type Library,
} from "@openuidev/lang-core"
import { z } from "zod"

/**
 * The OpenUI Lang face of the catalog (§6): one element per drawable type, the
 * shared props schema behind it, and the containers that nest them. Nothing here
 * copies a prop — an element's argument list *is* its catalog schema, in that
 * schema's key order — so the prompt a duck reads and the types the compiler
 * checks cannot drift apart.
 */

/** The statement every program is entered from, as OpenUI Lang spells it. */
export const ROOT_STATEMENT = "root"

/** The container the root statement is written with: a section is a canvas's frame (§6). */
export const CONTAINER = "Section"

/** Every type a program may name, the layout containers included. */
export const DRAWN = CATALOG_DRAWABLE_NAMES

/** The element name a catalog type is written as: `stats` is `Stats`. */
export function elementName(name: CatalogDrawableName): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** The catalog type an element name stands for. */
export function catalogName(element: string): CatalogDrawableName | undefined {
  return DRAWN.find((name) => elementName(name) === element)
}

/** A non-record schema takes one named argument in OpenUI, e.g. Image({ kind, url }). */
function singleArgument(name: CatalogComponentName) {
  return !(CATALOG_PROPS_SCHEMAS[name] instanceof z.ZodObject)
}

export function openuiPart(name: CatalogComponentName, props: Record<string, unknown>): CatalogBlock {
  return catalogPart(name, singleArgument(name) ? props[name] : props)
}

/**
 * One element's props, in the order a program passes them. A container's
 * children are the one thing it cannot be without, so they come before its own
 * settings: an optional argument left off in the middle would shift every
 * argument after it, and a skipped position cannot be written.
 */
function langProps(name: CatalogDrawableName, child: z.ZodTypeAny): z.ZodObject<z.ZodRawShape> {
  const shared = CATALOG_PROPS_SCHEMAS[name]
  if (!isCatalogLayout(name)) {
    if (singleArgument(name)) return z.object({ [name]: shared })
    return shared as z.ZodObject<z.ZodRawShape>
  }
  const shape = (shared as z.ZodObject<z.ZodRawShape>).shape
  // A field is required when it refuses to be absent; zod answers that by
  // parsing the absence, which no per-field wrapper exposes in v4.
  const required = (field: z.core.$ZodType): boolean => !z.safeParse(field, undefined).success
  const own = Object.entries(shape).filter(([key]) => key !== "children")
  return z.object({
    ...Object.fromEntries(own.filter(([, field]) => required(field))),
    children: z.array(child),
    ...Object.fromEntries(own.filter(([, field]) => !required(field))),
  })
}

/**
 * The library a program is written against. Elements are handed back to
 * `component`, which the drawing half turns into a React type; the core half
 * never draws and only needs the names.
 */
export function openuiLibrary<C>(component: (element: string) => C): Library<C> {
  const built: DefinedComponent<z.ZodObject<z.ZodRawShape>, C>[] = []
  // Every element draws any other, so the child union names components that are
  // built after the schemas holding it; the lazy list resolves them when a
  // program is parsed, by which time the library is whole.
  const child = z.lazy(() => {
    const [first, ...rest] = built.map((each) => each.ref)
    if (first === undefined) throw new Error("a canvas element is drawn inside a library")
    return z.union([first, ...rest])
  })
  for (const name of DRAWN) {
    built.push(
      defineComponent({
        name: elementName(name),
        props: langProps(name, child),
        description: CATALOG_COMPONENT_DESCRIPTIONS[name],
        component: component(elementName(name)),
      }),
    )
  }
  return createLibrary({
    components: built,
    root: CONTAINER,
    componentGroups: [
      {
        name: "Containers",
        components: DRAWN.filter(isCatalogLayout).map(elementName),
        notes: ["A container draws the elements it names, in the order it names them."],
      },
      {
        name: "Elements",
        components: DRAWN.filter((name) => !isCatalogLayout(name)).map(elementName),
        notes: ["An element is drawn by naming it in one container's children."],
      },
    ],
  })
}

/** The one program the prompt shows: a section holding columns, cards and a band. */
const EXAMPLE = [
  'root = Section("Latency", [split, check])',
  "split = Columns([median, tail])",
  'median = Card([p50], "p50", "the middle request")',
  'tail = Card([p99], "p99", "the slow ones")',
  'p50 = Stats([{"label": "p50", "value": "38 ms"}])',
  'p99 = Stats([{"label": "p99", "value": "412 ms"}])',
  'check = Band([graph], "caution")',
  'graph = Mermaid("graph TD; client --> api --> db")',
].join("\n")

/** The prompt a duck reads before it writes a canvas (§6): the library, and how a program is written. */
export function openuiPrompt(library: Library): string {
  return library.prompt({
    preamble:
      "You compose a canvas: an OpenUI Lang program the room draws beside the chat. Write the program itself, with no prose around it and no code fence.",
    additionalRules: [
      "One statement per line: `name = Element(arguments…)`. Arguments are positional, in the order the signature lists them.",
      `The first line is the root: ${ROOT_STATEMENT} = ${CONTAINER}(title, [the elements it draws]).`,
      "The children of a container are the names of the statements they draw, not their contents; the same element is drawn in one container only.",
      "A container's own settings come after its children, and an optional one may be left off only at the end.",
      "A title, a label or a caption is prose in the reader's own words; a value is quoted exactly as the code gave it.",
      "To change a canvas, send only the statements that change, each named as it already is: the rest is kept as written.",
    ],
    examples: [EXAMPLE],
  })
}

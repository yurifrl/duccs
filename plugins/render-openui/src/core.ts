import type { Renderer } from "@duck/contracts"
import { createParser, mergeStatements, type ParseResult } from "@openuidev/lang-core"
import { z } from "zod"

import { CONTAINER, DRAWN, ROOT_STATEMENT, openuiLibrary, openuiPrompt } from "./library"

/**
 * The core half of the OpenUI canvas (§6): what a duck writes, what a program
 * may say, and how one statement is replaced by name.
 *
 * A program is its own source. The catalog's other renderers split a layout from
 * the data behind it; here the layout carries its own literals, so the elements
 * a canvas is made of and the source the view draws are one text.
 */

// The core never draws: the element names stand in for components it does not own.
const library = openuiLibrary<string>((element) => element)
const parser = createParser(library.toJSONSchema(), CONTAINER)

/** Static parsing only. Rendering never executes statements or evaluates expressions. */
export function parseProgram(source: string): ParseResult {
  return parser.parse(source)
}
const prompt = openuiPrompt(library)

/** A statement line at the top level: `name = …`, but not `name == …`. */
const STATEMENT = /^\s*([A-Za-z_$][\w$]*)\s*=(?!=)/

/** What a source that is not text is told it should have been. */
const NOT_A_SOURCE = "a canvas source is OpenUI Lang text, not"

/** What a patch that is not text is told it should have been. */
const NOT_A_PATCH = "a canvas patch is OpenUI Lang statements, not"

/** What went wrong, in one line, whether or not it was thrown as an error. */
function reason(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * The parser's verdict on one program, as lines a duck can act on: it names the
 * element and the statement at fault, so a retry knows what to rewrite.
 */
function programErrors(program: string): string[] {
  let result: ParseResult
  try {
    result = parseProgram(program)
  } catch (cause) {
    return [`the program could not be parsed: ${reason(cause)}`]
  }

  const errors: string[] = []
  if (result.meta.incomplete) errors.push("the program is cut off: finish the last statement")
  for (const error of result.meta.errors) {
    // A warning is the parser saying it still renders; only errors stop it.
    if (error.severity === "warning") continue
    const where = error.statementId === undefined ? "" : ` (in ${error.statementId})`
    const path = error.path ? ` at ${error.path}` : ""
    errors.push(`${error.component}${where}${path}: ${error.message}`)
  }
  if (result.meta.unresolved.length > 0) {
    errors.push(`used but never defined: ${result.meta.unresolved.join(", ")}`)
  }
  if (result.root === null) {
    errors.push(`no root element: write ${ROOT_STATEMENT} = ${CONTAINER}("Title", [...])`)
  } else if (result.root.typeName !== CONTAINER) {
    errors.push(`the root is ${result.root.typeName}; a canvas is entered through ${CONTAINER}`)
  }
  return errors
}

/** The source a canvas holds: the program, as text, that a canvas may show. */
export const sourceSchema = z
  .string()
  .min(1)
  .superRefine((program, context) => {
    for (const error of programErrors(program)) context.addIssue({ code: "custom", message: error })
  })

/**
 * A patch is statements, not a document: the lines that replace statements of
 * the same name in the source, in the same language, so the merge is a name
 * match and everything the patch leaves out stays as written.
 */
export const patchInput = z.string().min(1)

/**
 * Every statement name in a source, in the order it is written. An action names
 * the element it came from by this id, so the list is the source's address book,
 * not its tree: a statement is an element whether or not it is reachable.
 */
export function elementIds(source: unknown): string[] {
  if (typeof source !== "string") return []
  const ids: string[] = []
  // Bracket depth and any open string carry across lines: an array of objects
  // spanning several lines must not be read as more statements.
  let depth = 0
  let quote = ""
  for (const line of source.split("\n")) {
    if (quote === "" && depth === 0) {
      const statement = STATEMENT.exec(line)
      if (statement !== null) ids.push(statement[1])
    }
    for (let i = 0; i < line.length; i++) {
      const character = line[i]
      if (quote !== "") {
        if (character === "\\") i++
        else if (character === quote) quote = ""
        continue
      }
      if (character === "#") break
      if (character === '"' || character === "'" || character === "`") quote = character
      else if (character === "(" || character === "[" || character === "{") depth++
      else if (character === ")" || character === "]" || character === "}")
        depth = Math.max(0, depth - 1)
    }
  }
  return ids
}

export const openuiRenderer: Renderer = {
  id: "render-openui",
  renderer: "openui",
  components: [...DRAWN],
  source: sourceSchema,
  patchInput,
  prompt: () => prompt,
  validate: (source) =>
    typeof source === "string"
      ? programErrors(source)
      : [`${NOT_A_SOURCE} ${source === null ? "null" : typeof source}`],
  /**
   * A patch names the statements it replaces; the rest of the source is kept as
   * written, including the statements the patch does not mention. The result is
   * checked before it is answered, so a patch that would leave the source
   * unparsable is refused instead of stored.
   */
  patch: (source, patch) => {
    if (typeof source !== "string") {
      return { errors: [`${NOT_A_SOURCE} ${source === null ? "null" : typeof source}`] }
    }
    const edit = patchInput.safeParse(patch)
    if (!edit.success) {
      return { errors: [`${NOT_A_PATCH} ${patch === null ? "null" : typeof patch}`] }
    }
    let merged: string
    try {
      merged = mergeStatements(source, edit.data, ROOT_STATEMENT)
    } catch (cause) {
      return { errors: [`the patch could not be applied: ${reason(cause)}`] }
    }
    const errors = programErrors(merged)
    return errors.length === 0 ? { source: merged, errors: [] } : { errors }
  },
  elementIds,
}

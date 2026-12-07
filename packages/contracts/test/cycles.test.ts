import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const SRC = join(import.meta.dir, "..", "src")

/**
 * The sibling modules a file imports or re-exports from at runtime, by bare
 * module name. A type-only specifier is erased before it runs, so it cannot
 * order two modules and is not an edge here.
 */
function edgesOf(module: string): string[] {
  const source = readFileSync(join(SRC, `${module}.ts`), "utf8")
  const edges: string[] = []
  for (const match of source.matchAll(/(?:import|export)\s+([^"']*?)from\s+"\.\/([\w-]+)"/g)) {
    const clause = (match[1] as string).trim()
    const braces = /\{([\s\S]*)\}/.exec(clause)?.[1]
    const names =
      braces === undefined
        ? []
        : braces
            .split(",")
            .map((name) => name.trim())
            .filter((name) => name.length > 0)
    const typeOnly =
      /^type\s/.test(clause) ||
      (names.length > 0 && names.every((name) => name.startsWith("type ")))
    if (!typeOnly) edges.push(match[2] as string)
  }
  return edges
}

const MODULES = readdirSync(SRC)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => name.slice(0, -3))
  .sort()

/** A path that leaves `root` and comes back to it, or nothing. */
function cycleFrom(root: string, edges: Map<string, string[]>): string[] | undefined {
  const path: string[] = []

  const visit = (module: string): string[] | undefined => {
    const seen = path.indexOf(module)
    if (seen !== -1) return [...path.slice(seen), module]
    path.push(module)
    for (const next of edges.get(module) ?? []) {
      const cycle = visit(next)
      if (cycle !== undefined) return cycle
    }
    path.pop()
    return undefined
  }

  return visit(root)
}

describe("module graph", () => {
  test("no module reaches itself through its imports, so load order never matters", () => {
    const edges = new Map(MODULES.map((module) => [module, edgesOf(module)]))
    const cycles = MODULES.map((module) => cycleFrom(module, edges)).filter(
      (cycle) => cycle !== undefined,
    )
    expect(cycles).toEqual([])
  })
})

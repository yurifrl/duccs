import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"

import { repoRoot } from "./compose"

/**
 * The layout the build assumes (§2, F25): which manifest declares what the code
 * actually imports, and where a module may reach. These read the checkout rather
 * than run it, because the slips are in the files, not in a value.
 */

const ROOT = join(import.meta.dir, "..", "..", "..")

const read = (path: string): string => readFileSync(join(ROOT, path), "utf8")

const manifest = (path: string): Record<string, Record<string, string> | undefined> =>
  JSON.parse(read(path)) as Record<string, Record<string, string> | undefined>

/** Every source file under one package's `src`, relative to the repo root. */
function sourcesUnder(packageDir: string): string[] {
  const found: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue
        walk(path)
        continue
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue
      found.push(relative(ROOT, path))
    }
  }
  walk(join(ROOT, packageDir, "src"))
  return found.sort()
}

/** The specifiers one file imports or re-exports at runtime, by their text. */
function specifiersOf(file: string): string[] {
  return [...read(file).matchAll(/(?:from|import)\s+["']([^"']+)["']/g)].map(
    (match) => match[1] ?? "",
  )
}

/** One relative import that resolves outside the package whose `src` holds the file. */
interface Crossing {
  file: string
  specifier: string
}

function crossings(): Crossing[] {
  const roots = [...readdirSync(join(ROOT, "packages")).map((n) => `packages/${n}`)]
    .concat(readdirSync(join(ROOT, "plugins")).map((n) => `plugins/${n}`))
    .concat(readdirSync(join(ROOT, "apps")).map((n) => `apps/${n}`))

  const found: Crossing[] = []
  for (const packageDir of roots) {
    if (!existsSync(join(ROOT, packageDir, "src"))) continue
    const boundary = join(ROOT, packageDir) + sep
    for (const file of sourcesUnder(packageDir)) {
      for (const specifier of specifiersOf(file)) {
        if (!specifier.startsWith(".")) continue
        const target = resolve(dirname(join(ROOT, file)), specifier)
        if (target.startsWith(boundary)) continue
        found.push({ file, specifier })
      }
    }
  }
  return found.sort((a, b) => `${a.file}${a.specifier}`.localeCompare(`${b.file}${b.specifier}`))
}

describe("the checkout layout the app assumes (F25)", () => {
  test("repoRoot answers the checkout the app was started from", () => {
    // Read from `import.meta.dir`, so this holds for a source run and must keep
    // holding for whatever a fix derives the root from.
    expect(existsSync(join(repoRoot(), "package.json"))).toBe(true)
    const manifest = readFileSync(join(repoRoot(), "package.json"), "utf8")
    expect(Array.isArray(JSON.parse(manifest).workspaces)).toBe(true)
    expect(existsSync(join(repoRoot(), "plugins", "watcher", "plugin.json"))).toBe(true)
  })

  test("the composition root names the two build folders it sits beside", () => {
    const source = read("packages/app/src/compose.ts")

    // The layout is spelled out against the repo root rather than configured.
    expect(source).toContain('appDist: join(repoRoot(), "apps", "web", "dist")')
    expect(source).toContain('bundledPluginsDir: join(repoRoot(), "plugins")')
  })

  test("core imports zod at runtime and declares it only under devDependencies", () => {
    // The need is real: `core.ts` reads zod while the app runs.
    expect(specifiersOf("packages/core/src/core.ts")).toContain("zod")

    const core = manifest("packages/core/package.json")
    expect(core.devDependencies?.zod).toBe("4.6.7")
    expect(core.dependencies?.zod).toBeUndefined()
  })

  test("the app declares zod and imports it nowhere", () => {
    const app = manifest("packages/app/package.json")
    expect(app.devDependencies?.zod).toBe("4.6.7")

    const importers = sourcesUnder("packages/app").filter((file) =>
      specifiersOf(file).includes("zod"),
    )
    expect(importers).toEqual([])
  })

  test("the app imports the pi-ai SDK directly beside the adapter that owns it", () => {
    const app = manifest("packages/app/package.json")
    expect(app.dependencies?.["@earendil-works/pi-ai"]).toBe("1.8.0")

    expect(specifiersOf("packages/app/src/child.ts")).toContain("@earendil-works/pi-ai/models")
    expect(specifiersOf("packages/app/scripts/probe-models.ts")).toContain("@earendil-works/pi-ai")
  })

  test("the only relative imports crossing a package boundary are the two the report names", () => {
    // A fix turns this list into the empty one: a module reaches into another
    // package through its exports, never through its `src`.
    const canvas = "plugins/capabilities/src/canvas/canvas.test.ts"
    expect(crossings()).toEqual([
      { file: canvas, specifier: "../../../render-json-render/src/core" },
      { file: canvas, specifier: "../../../render-openui/src/core" },
    ])
  })
})

/**
 * The tunables and per-duck limits (F12): `limits.ts` says "Nothing in another
 * package re-declares one", and it is also where several of them are read by
 * nobody. A fix that starts honouring one moves it out of these lists.
 */

/** Every product source file, relative to the repo root. Tests are not product code. */
let product: string[] | undefined
function productSources(): string[] {
  if (product !== undefined) return product
  const roots = [
    ...readdirSync(join(ROOT, "packages")).map((name) => `packages/${name}`),
    ...readdirSync(join(ROOT, "plugins")).map((name) => `plugins/${name}`),
    ...readdirSync(join(ROOT, "apps")).map((name) => `apps/${name}`),
  ].filter((packageDir) => existsSync(join(ROOT, packageDir, "src")))
  product = roots
    .flatMap(sourcesUnder)
    .filter((file) => !/\.test\.tsx?$/.test(file) && !file.endsWith("/testing.ts"))
  return product
}

/** The names `limits.ts` exports, in the order it declares them. */
function tunables(): string[] {
  return [...read("packages/contracts/src/limits.ts").matchAll(/^export const ([A-Z_]+)/gm)].map(
    (match) => match[1] ?? "",
  )
}

/** The product files outside `limits.ts` that name one tunable. */
function readersOf(tunable: string): string[] {
  return productSources().filter((file) => {
    if (file === "packages/contracts/src/limits.ts") return false
    return new RegExp(`\\b${tunable}\\b`).test(read(file))
  })
}

/** The per-duck limits some code outside the sheet's form and the app's draft reads. */
function enforcedDuckLimits(): string[] {
  const fields = ["maxTurns", "duckCallDepth", "turnTimeoutMs", "budgetUsd", "compaction"]
  return fields.filter((field) =>
    productSources().some((file) => {
      if (file.startsWith("packages/ui/") || file.startsWith("apps/web/")) return false
      return read(file).includes(`limits.${field}`)
    }),
  )
}

describe("the tunables nobody reads (F12)", () => {
  test("seven of the constants limits.ts declares have no reader outside it", () => {
    // A fix either gives each one a reader or deletes it; either way this list
    // shrinks, and the one it leaves behind says which turn was half-done. Only
    // test files name `MARK_LATENCY_TARGET_MS`, so it counts as unread here.
    const unread = tunables().filter((tunable) => readersOf(tunable).length === 0)
    expect(unread.sort()).toEqual([
      "CHANGE_RECORDS_PER_ROOM",
      "DUCK_CALL_TIMEOUT_MS",
      "FIRST_PART_TARGET_MS",
      "MARK_LATENCY_TARGET_MS",
      "MAX_SEARCH_MATCHES",
      "SQLITE_BUSY_TIMEOUT_MS",
      "SURFACE_PROGRESS_MIN_CALL_MS",
    ])
  })

  test("a duck's turn timeout and its round cap are the only limits a run enforces", () => {
    // `budgetUsd`, `compaction` and `duckCallDepth` are drawn by the sheet and
    // copied by the app's draft, and read by nothing that runs a turn.
    expect(enforcedDuckLimits()).toEqual(["maxTurns", "turnTimeoutMs"])
  })
})

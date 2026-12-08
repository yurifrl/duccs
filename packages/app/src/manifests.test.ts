import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"

import { repoRoot } from "./compose"

/**
 * Where the app believes it is (F25): the root it derives must answer the
 * checkout it was started from, because the bundled plugins and the web build
 * are found beside it. Whatever a fix derives the root from — this file's own
 * path, an env var, an argument — a source run has to land here.
 */
describe("the checkout layout the app assumes (F25)", () => {
  test("repoRoot answers the checkout the app was started from", () => {
    expect(existsSync(join(repoRoot(), "package.json"))).toBe(true)
    const manifest = readFileSync(join(repoRoot(), "package.json"), "utf8")
    expect(Array.isArray(JSON.parse(manifest).workspaces)).toBe(true)
    expect(existsSync(join(repoRoot(), "plugins", "watcher", "plugin.json"))).toBe(true)
  })
})

const GROUPS = ["packages", "plugins", "apps"]

/** The folders a package's code sits in: what it ships, and the scripts run by hand. */
const FOLDERS = ["src", "scripts"]

/** A module the runtime answers itself, so no manifest has to declare it. */
const BUILTIN = /^(?:node:|bun$|bun:)/

/** Every workspace package: a directory in one of the groups that declares a manifest. */
function workspacePackages(): string[] {
  const root = repoRoot()
  return GROUPS.flatMap((group) =>
    readdirSync(join(root, group), { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && existsSync(join(root, group, entry.name, "package.json")),
      )
      .map((entry) => join(root, group, entry.name)),
  )
}

/**
 * The files a package's code sits in, and which of them never ship: a test, and a script,
 * which is run by hand against the checkout rather than deployed with the package.
 */
function sourcesOf(dir: string): { file: string; development: boolean }[] {
  const files: string[] = []
  const walk = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (/\.tsx?$/.test(entry.name)) files.push(child)
    }
  }
  for (const folder of FOLDERS) {
    const path = join(dir, folder)
    if (existsSync(path)) walk(path)
  }
  return files.map((file) => ({
    file,
    development: /\.test\.tsx?$/.test(file) || !file.startsWith(join(dir, "src")),
  }))
}

/** The package a specifier names, or nothing for a relative path or a builtin. */
function packageOf(spec: string): string {
  if (spec.startsWith(".") || spec.startsWith("/") || BUILTIN.test(spec)) return ""
  const parts = spec.split("/")
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] as string)
}

/** The package a file belongs to: the nearest folder above it that declares a manifest. */
function packageRootOf(file: string): string {
  let dir = dirname(file)
  while (dir !== dirname(dir) && !existsSync(join(dir, "package.json"))) dir = dirname(dir)
  return dir
}

const SPECIFIERS = [/from\s+["']([^"']+)["']/g, /^\s*import\s+["']([^"']+)["']/gm]

/** Every module a file names, as it is written there. */
function specifiersIn(file: string): string[] {
  const source = readFileSync(file, "utf8")
  return SPECIFIERS.flatMap((pattern) =>
    [...source.matchAll(pattern)].map((match) => match[1] as string),
  )
}

/**
 * What a package runs on (F25): a module it imports at runtime has to be a
 * dependency of its own manifest, because an install that keeps only those is
 * how the package is deployed. A test or a script may name a devDependency,
 * since neither ships.
 */
describe("the dependencies a package declares (F25)", () => {
  test("every module a package imports is one it declares", () => {
    const undeclared = workspacePackages().flatMap((dir) => {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
      const shipped = new Set([
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.peerDependencies ?? {}),
      ])
      const devDependencies = new Set(Object.keys(manifest.devDependencies ?? {}))
      return sourcesOf(dir).flatMap(({ file, development }) =>
        specifiersIn(file)
          .filter((spec) => {
            const name = packageOf(spec)
            if (name.length === 0) return false
            if (shipped.has(name)) return false
            return !(development && devDependencies.has(name))
          })
          .map((spec) => `${relative(repoRoot(), file)}: ${spec}`),
      )
    })
    expect(undeclared).toEqual([])
  })

  /** The crossings kept on purpose: a dev probe reads core's internals, which stay unexported. */
  const DEV_PROBE_CROSSINGS: Record<string, true> = {
    "packages/app/scripts/probe-models.ts: ../../core/src/ducks/input": true,
    "packages/app/scripts/probe-models.ts: ../../core/src/ducks/prompt": true,
  }

  /**
   * Where a package's code may reach (F25): another package is asked for by name, through
   * what its manifest exports, so its own source layout stays its own business.
   */
  test("no relative import leaves its package", () => {
    const crossings = workspacePackages().flatMap((dir) =>
      sourcesOf(dir).flatMap(({ file }) =>
        specifiersIn(file)
          .filter((spec) => spec.startsWith("."))
          .filter((spec) => packageRootOf(resolve(dirname(file), spec)) !== dir)
          .map((spec) => `${relative(repoRoot(), file)}: ${spec}`)
          .filter((crossing) => DEV_PROBE_CROSSINGS[crossing] !== true),
      ),
    )
    expect(crossings).toEqual([])
  })
})

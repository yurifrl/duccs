import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"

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

/** A module the runtime answers itself, so no manifest has to declare it. */
const BUILTIN = /^(?:node:|bun$|bun:)/

/** Every workspace package: a directory in one of the groups that declares a manifest. */
function workspacePackages(): string[] {
  const root = repoRoot()
  return GROUPS.flatMap((group) =>
    readdirSync(join(root, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, group, entry.name, "package.json")))
      .map((entry) => join(root, group, entry.name)),
  )
}

/** The files a package ships from `src`, and the ones it only tests with. */
function sourcesOf(dir: string): { file: string; test: boolean }[] {
  const found: { file: string; test: boolean }[] = []
  const walk = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (/\.tsx?$/.test(entry.name)) found.push({ file: child, test: /\.test\.tsx?$/.test(entry.name) })
    }
  }
  const src = join(dir, "src")
  if (existsSync(src)) walk(src)
  return found
}

/** The package a specifier names, or nothing for a relative path or a builtin. */
function packageOf(spec: string): string {
  if (spec.startsWith(".") || spec.startsWith("/") || BUILTIN.test(spec)) return ""
  const parts = spec.split("/")
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] as string)
}

const SPECIFIERS = [/from\s+["']([^"']+)["']/g, /^\s*import\s+["']([^"']+)["']/gm]

/**
 * What a package runs on (F25): a module it imports at runtime has to be a
 * dependency of its own manifest, because an install that keeps only those is
 * how the package is deployed. A test may name a devDependency, since tests
 * never ship.
 */
describe("the dependencies a package declares (F25)", () => {
  test("every module a package imports from src is one it declares", () => {
    const undeclared = workspacePackages().flatMap((dir) => {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"))
      const shipped = new Set([
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.peerDependencies ?? {}),
      ])
      const development = new Set(Object.keys(manifest.devDependencies ?? {}))
      return sourcesOf(dir).flatMap(({ file, test }) => {
        const source = readFileSync(file, "utf8")
        return SPECIFIERS.flatMap((pattern) =>
          [...source.matchAll(pattern)].map((match) => packageOf(match[1] as string)),
        )
          .filter((name) => name.length > 0 && !shipped.has(name) && !(test && development.has(name)))
          .map((name) => `${relative(repoRoot(), file)}: ${name}`)
      })
    })
    expect(undeclared).toEqual([])
  })
})

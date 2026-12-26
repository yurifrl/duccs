import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"

import { PluginManifestSchema } from "@duck/contracts"
import { satisfiesBuildVersion } from "@duck/core"

import { APP_VERSION, repoRoot } from "./compose"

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

// Match the bare import keyword, including type queries. A property, identifier
// or a directive such as @import in an embedded example names no JS dependency.
const DYNAMIC_IMPORT = /(?<![.$@\w])import\s*\(\s*["']([^"']+)["']/g
const SPECIFIERS = [DYNAMIC_IMPORT, /from\s+["']([^"']+)["']/g, /^\s*import\s+["']([^"']+)["']/gm]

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
  test("dynamic imports include type queries and exclude prefixed names in examples", () => {
    const source = [
      'const lazy = import ("node:fs")',
      'type Path = typeof import("node:path")',
      'object.import("member")',
      '$import("identifier")',
      'const example = `const std = @import("std");`',
    ].join("\n")
    expect([...source.matchAll(DYNAMIC_IMPORT)].map(match => match[1])).toEqual(["node:fs", "node:path"])
  })

  test("client adapters cannot reach domain stores and the core cannot import adapters", () => {
    const forbidden: Record<string, RegExp> = {
      "packages/core": /^@(?:modelcontextprotocol\/|duck\/(?!contracts(?:\/|$)))/,
      "packages/client": /^@duck\/(?!contracts(?:\/|$))/,
    }
    const crossings = workspacePackages().flatMap((dir) => {
      const path = relative(repoRoot(), dir)
      const denied = path.startsWith("apps/")
        ? /^@duck\/(?:core|engine-|plugin-|app(?!\/runtime$))/
        : forbidden[path]
      if (!denied) return []
      return sourcesOf(dir).flatMap(({ file, development }) =>
        development ? [] : specifiersIn(file).filter((spec) => denied.test(spec))
          .map((spec) => `${relative(repoRoot(), file)} imports ${spec}`),
      )
    })
    expect(crossings).toEqual([])
  })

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

/** The version the root `package.json` declares, read the way a person opening the file would. */
function declaredVersion(): string {
  const file = join(repoRoot(), "package.json")
  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
  const version =
    typeof parsed === "object" && parsed !== null && "version" in parsed ? parsed.version : undefined
  if (typeof version !== "string" || version.length === 0) {
    throw new Error(`${relative(repoRoot(), file)} declares no version`)
  }
  return version
}

/** Every manifest the build ships: one `plugin.json` per folder beside the app (§2). */
function bundledManifests(): string[] {
  const root = join(repoRoot(), "plugins")
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name, "plugin.json"))
    .filter((file) => existsSync(file))
}

/**
 * The versions the build declares (§2): the app's own is the root `package.json`'s, and every plugin
 * the build ships asks for a version this build meets. A gate that compares a version nobody bumps
 * refuses nothing, and a manifest this build does not satisfy would be refused by its own release.
 */
describe("the versions the app and its plugins declare (§2)", () => {
  test("the build's version is the one the root package.json declares", () => {
    expect(APP_VERSION).toBe(declaredVersion())
  })

  test("every plugin the build ships asks for a version this build meets", () => {
    const files = bundledManifests()
    expect(files.length).toBeGreaterThan(0)

    const refused = files
      .map((file) => ({
        file,
        manifest: PluginManifestSchema.parse(JSON.parse(readFileSync(file, "utf8"))),
      }))
      .filter(({ manifest }) => !satisfiesBuildVersion(APP_VERSION, manifest.appVersion))
      .map(({ file, manifest }) => `${relative(repoRoot(), file)}: needs ${manifest.appVersion}`)

    expect(refused).toEqual([])
  })
})

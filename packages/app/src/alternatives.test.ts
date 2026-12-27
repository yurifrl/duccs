import { expect, test } from "bun:test"
import { join, relative, resolve } from "node:path"

test("bundled alternatives stay independent of clients, host services and executable tools", async () => {
  const entry = join(import.meta.dir, "alternatives.ts")
  const root = resolve(import.meta.dir, "../../..")
  // With no outdir Bun returns the bundle in memory.
  const build = await Bun.build({ entrypoints: [entry], target: "bun", metafile: true })
  expect(build.success).toBe(true)
  const inputs = Object.keys(build.metafile!.inputs).map(path => relative(root, path).replaceAll("\\", "/"))
  expect(inputs).toContain("packages/app/src/alternatives.ts")
  const forbidden = [
    /^apps\//,
    /^packages\/(?!contracts\/|app\/src\/alternatives\.ts$)/,
    /^plugins\/capabilities\/src\/(?!.*\balternatives\.ts$)/,
    /^plugins\/(?!capabilities\/|render-)/,
    /^plugins\/[^/]+\/src\/(?:index\.ts|.*\.tsx)$/,
    /node_modules\/(?:react|react-dom|@opentui|@tauri-apps)\//,
  ]
  expect(inputs.filter(path => forbidden.some(rule => rule.test(path)))).toEqual([])
  // Bun leaves host built-ins such as node:fs external to the bundle.
  expect(Object.values(build.metafile!.outputs).flatMap(output => output.imports)).toEqual([])
})

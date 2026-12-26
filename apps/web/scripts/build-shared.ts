/**
 * Writes `dist/shared/<name>.js` for every module the app shares with plugin views, and checks that
 * `index.html` maps each bare name to it. Each file re-exports, by name, from the table the app sets
 * on `globalThis` at start, so a plugin view and the app use one instance of each module.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { sharedPath } from "../src/shared-imports"
import { SHARED_GLOBAL, SHARED_MODULES } from "../src/shared"

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

function sharedFiles() {
  return Object.entries(SHARED_MODULES).map(([name, module]) => {
    const names = Object.keys(module).filter((key) => key !== "default" && IDENTIFIER.test(key))
    const lines = [
      `const shared = globalThis[${JSON.stringify(SHARED_GLOBAL)}]?.[${JSON.stringify(name)}]`,
      `if (shared === undefined) throw new Error(${JSON.stringify(`the app has not shared "${name}" yet`)})`,
      `export default shared.default ?? shared`,
      ...names.map((key) => `export const ${key} = shared[${JSON.stringify(key)}]`),
      "",
    ]
    return { name, path: sharedPath(name), source: lines.join("\n") }
  })
}

export function writeShared(dist: string) {
  mkdirSync(join(dist, "shared"), { recursive: true })
  for (const file of sharedFiles()) writeFileSync(join(dist, file.path), file.source)
}

/** Read the emitted map and its modules back, including on an offline desktop build. */
export function verifyShared(dist: string) {
  const html = readFileSync(join(dist, "index.html"), "utf8")
  const maps: string[] = []
  new HTMLRewriter().on("script[type=importmap i]", {
    element() { maps.push("") },
    text(chunk) { maps[maps.length - 1] += chunk.text },
  }).transform(html)
  if (maps.length !== 1) throw new Error("Expected exactly one shared import map")
  const { imports } = JSON.parse(maps[0])
  const files = sharedFiles()
  if (Object.keys(imports).length !== files.length) throw new Error("Unexpected shared imports")
  for (const file of files) {
    if (imports[file.name] !== `./${file.path}` ||
        readFileSync(join(dist, file.path), "utf8") !== file.source) {
      throw new Error(`Invalid shared import: ${file.name}`)
    }
  }
}

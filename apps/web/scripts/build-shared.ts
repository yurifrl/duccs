/**
 * Writes `dist/shared/<name>.js` for every module the app shares with plugin views, and checks that
 * `index.html` maps each bare name to it. Each file re-exports, by name, from the table the app sets
 * on `globalThis` at start, so a plugin view and the app use one instance of each module.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// Tamagui reads `process.env` flags and expects a browser-like global when its package is loaded.
import { SHARED_GLOBAL, SHARED_MODULES } from "../src/shared"

const dist = join(import.meta.dir, "..", "dist")
const out = join(dist, "shared")
mkdirSync(out, { recursive: true })

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/

/** `react/jsx-runtime` → `react__jsx-runtime.js`: one flat folder, no path the server must nest. */
export const sharedFile = (name: string): string => `${name.replace(/^@/, "").replaceAll("/", "__")}.js`

const html = readFileSync(join(dist, "index.html"), "utf8")
for (const [name, module] of Object.entries(SHARED_MODULES)) {
  const names = Object.keys(module).filter((key) => key !== "default" && IDENTIFIER.test(key))
  const lines = [
    `const shared = globalThis[${JSON.stringify(SHARED_GLOBAL)}]?.[${JSON.stringify(name)}]`,
    `if (shared === undefined) throw new Error(${JSON.stringify(`the app has not shared "${name}" yet`)})`,
    `export default shared.default ?? shared`,
    ...names.map((key) => `export const ${key} = shared[${JSON.stringify(key)}]`),
    "",
  ]
  writeFileSync(join(out, sharedFile(name)), lines.join("\n"))
  if (!html.includes(`"${name}": "/shared/${sharedFile(name)}"`)) {
    throw new Error(`index.html's import map has no entry for "${name}" → /shared/${sharedFile(name)}`)
  }
}
console.log(`shared modules written: ${Object.keys(SHARED_MODULES).join(", ")}`)

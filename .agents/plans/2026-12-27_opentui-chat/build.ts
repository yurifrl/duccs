// bun .agents/plans/2026-12-27_opentui-chat/build.ts /tmp/ducc-chat.html
// Bundle the real contracts and sample views into a single offline review file.
import { join, relative } from "node:path"
import { RegisteredCapabilitySchema, type RegisteredCapability } from "../../../packages/contracts/src/index"
import { configSchemaOf } from "../../../packages/core/src/plugins/registrations"
import manifest from "../../../plugins/capabilities/plugin.json"
import { createCanvasCapability } from "../../../plugins/capabilities/src/canvas"
import { htmlCapability } from "../../../plugins/capabilities/src/html"
import { markdownCapability } from "../../../plugins/capabilities/src/markdown"

// Only these bundled page declarations are in scope. There is no plugin loader,
// settings store or active renderer registry in this standalone build.
function pageDeclarations(): RegisteredCapability[] {
  const canvas = createCanvasCapability({ get: () => undefined })
  return [canvas, htmlCapability, markdownCapability].map(({ id, description, configSchema, tabTypes, pageTitles }) =>
    RegisteredCapabilitySchema.parse({
      pluginId: manifest.id,
      id,
      description,
      configSchema: configSchemaOf(configSchema),
      tabTypes: tabTypes ?? [],
      pageTitles,
    }),
  )
}

const metadata: Bun.BunPlugin = {
  name: "bundled-page-declarations",
  setup(build) {
    build.onResolve({ filter: /^\.\/capabilities$/ }, () => ({ path: "pages", namespace: "mock" }))
    build.onLoad({ filter: /^pages$/, namespace: "mock" }, () => ({
      loader: "js",
      contents: `export const capabilities = ${JSON.stringify(pageDeclarations())}`,
    }))
  },
}

const destination = process.argv[2]
if (!destination?.endsWith(".html")) throw new Error("Provide an output .html file")
const [shell, bundle] = await Promise.all([
  Bun.file(join(import.meta.dir, "index.html")).text(),
  Bun.build({
    entrypoints: [join(import.meta.dir, "app.ts")],
    plugins: [metadata],
    target: "browser",
    format: "iife",
    minify: true,
    metafile: true,
    env: "disable",
  }),
])
if (!bundle.success) throw new AggregateError(bundle.logs)
if (!bundle.metafile) throw new Error("Cannot verify offline bundle inputs")
// Only the offline UI, contract schemas and these pure display/edit functions belong in the browser.
const root = join(import.meta.dir, "../../..")
const pureInputs = new Set([
  "packages/client/src/capability-settings.ts",
  "packages/client/src/composer.ts",
  "packages/client/src/drafts.ts",
  "plugins/capabilities/src/blocks/alternatives.ts",
])
for (const input of Object.keys(bundle.metafile.inputs)) {
  if (input === "mock:pages" || /^[\w-]+\.ts$/.test(relative(import.meta.dir, input))) continue
  const path = relative(root, input)
  if (pureInputs.has(path) || path.startsWith("packages/contracts/src/")) continue
  if (/^node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?zod\//.test(path)) continue
  throw new Error(`Unexpected application code in the offline mock: ${input}`)
}
const [script] = bundle.outputs
if (!script || bundle.outputs.length !== 1) throw new Error("Expected one inline JavaScript bundle")
const js = (await script.text()).replaceAll(/<\/script/gi, "<\\/script")
const digest = new Bun.CryptoHasher("sha256").update(js).digest("base64")
const policy = `default-src 'none'; connect-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'`
const html = shell
  .replace('<meta charset="utf-8">', `$&\n<meta http-equiv="Content-Security-Policy" content="${policy}">`)
  .replace('<script type="module" src="./app.ts"></script>', () => `<script>${js}</script>`)
if (!html.includes(policy) || !html.includes(`<script>${js}</script>`)) {
  throw new Error("The mock template must contain the charset and app entry tags")
}
await Bun.write(destination, html)

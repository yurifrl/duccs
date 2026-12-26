/** Vite reads this registry without executing browser dependencies. Each alias
 * has a statically imported namespace in shared.ts, checked by TypeScript. */
export const SHARED_NAMES = {
  autocomplete: "@codemirror/autocomplete",
  language: "@codemirror/language",
  lint: "@codemirror/lint",
  lsp: "@codemirror/lsp-client",
  state: "@codemirror/state",
  view: "@codemirror/view",
  contracts: "@duck/contracts",
  limits: "@duck/contracts/limits",
  ui: "@duck/ui",
  react: "react",
  reactDom: "react-dom",
  reactDomClient: "react-dom/client",
  jsxRuntime: "react/jsx-runtime",
  zod: "zod/v4",
  zodCore: "zod/v4/core",
} as const

/** The browser and the build use the same relative path under every release. */
export function sharedPath(name: string) {
  return `shared/${name.replace(/^@/, "").replaceAll("/", "__")}.js`
}

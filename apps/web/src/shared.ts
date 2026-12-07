/**
 * The modules a plugin's view shares with the app (§2, §6). A plugin's browser module is built with
 * these left as bare imports, so it draws with the app's own React and component set instead of a
 * second copy. `index.html` maps each bare name to a small module under `/shared/` that re-exports
 * from this table; `scripts/build-shared.ts` writes those modules from the same list.
 */
import * as contracts from "@duck/contracts"
import * as ui from "@duck/ui"
import * as react from "react"
import * as reactDom from "react-dom"
import * as reactDomClient from "react-dom/client"
import * as jsxRuntime from "react/jsx-runtime"
import * as zod from "zod/v4"

/** The bare import names a plugin view may leave unresolved, and what each resolves to. */
export const SHARED_MODULES = {
  react,
  "react/jsx-runtime": jsxRuntime,
  "react-dom": reactDom,
  "react-dom/client": reactDomClient,
  "@duck/ui": ui,
  "@duck/contracts": contracts,
  "zod/v4": zod,
} as const

/** The global the `/shared/` modules read; set before any plugin view is imported. */
export const SHARED_GLOBAL = "__duckShared"

export function shareModules(): void {
  ;(globalThis as Record<string, unknown>)[SHARED_GLOBAL] = SHARED_MODULES
}

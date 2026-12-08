/**
 * The modules a plugin's view shares with the app (§2, §6). A plugin's browser module is built with
 * these left as bare imports, so it draws with the app's own React and component set instead of a
 * second copy. `index.html` maps each bare name to a small module under `/shared/` that re-exports
 * from this table; `scripts/build-shared.ts` writes those modules from the same list.
 */

import type { SHARED_MODULE_NAMES } from "@duck/contracts"
import * as contracts from "@duck/contracts"
import * as ui from "@duck/ui"
import * as react from "react"
import * as jsxRuntime from "react/jsx-runtime"
import * as reactDom from "react-dom"
import * as reactDomClient from "react-dom/client"
import * as zod from "zod/v4"

/**
 * What each bare name resolves to, keyed by the contract's closed list: a name the list has and
 * this table lacks is a type error, so `index.html`'s import map, `scripts/build-shared.ts` and
 * this table cannot drift from what a plugin view is allowed to import (§2, §6).
 */
export const SHARED_MODULES: Record<(typeof SHARED_MODULE_NAMES)[number], object> = {
  react,
  "react/jsx-runtime": jsxRuntime,
  "react-dom": reactDom,
  "react-dom/client": reactDomClient,
  "@duck/ui": ui,
  "@duck/contracts": contracts,
  "zod/v4": zod,
}

/** The global the `/shared/` modules read; set before any plugin view is imported. */
export const SHARED_GLOBAL = "__duckShared"

export function shareModules(): void {
  ;(globalThis as Record<string, unknown>)[SHARED_GLOBAL] = SHARED_MODULES
}

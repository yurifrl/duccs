/**
 * The modules a plugin's view shares with the app (§2, §6). A plugin's browser module is built with
 * these left as bare imports, so it draws with the app's own React and component set instead of a
 * second copy. `index.html` maps each bare name to a small module under `/shared/` that re-exports
 * from this table; `scripts/build-shared.ts` writes those modules from the same list.
 */
import * as autocomplete from "@codemirror/autocomplete"
import * as language from "@codemirror/language"
import * as lint from "@codemirror/lint"
import * as lsp from "@codemirror/lsp-client"
import * as state from "@codemirror/state"
import * as view from "@codemirror/view"
import * as contracts from "@duck/contracts"
import * as limits from "@duck/contracts/limits"
import * as ui from "@duck/ui"
import * as react from "react"
import * as reactDom from "react-dom"
import * as reactDomClient from "react-dom/client"
import * as jsxRuntime from "react/jsx-runtime"
import * as zod from "zod/v4"
import * as zodCore from "zod/v4/core"

import { SHARED_NAMES } from "./shared-imports"

const namespaces = {
  autocomplete, language, lint, lsp, state, view, contracts, limits, ui,
  react, reactDom, reactDomClient, jsxRuntime, zod, zodCore,
} satisfies Record<keyof typeof SHARED_NAMES, object>

export const SHARED_MODULES = Object.fromEntries(
  Object.entries(SHARED_NAMES).map(([alias, name]) => [name, namespaces[alias as keyof typeof namespaces]]),
)

/** The global the `/shared/` modules read; set before any plugin view is imported. */
export const SHARED_GLOBAL = "__duckShared"

export function shareModules(): void {
  ;(globalThis as Record<string, unknown>)[SHARED_GLOBAL] = SHARED_MODULES
}

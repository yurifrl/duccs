import { MODEL_DRIVER_ID, type DuckSpec } from "@duck/contracts"
import type { DuckDraft } from "@duck/ui"

const BLANK: DuckDraft = {
  id: "",
  name: "",
  title: "",
  description: "",
  color: "#2e6a4e",
  origin: "custom",
  driver: undefined,
  instructions: "",
  replyStyle: "",
  blind: false,
  model: undefined,
  skills: [],
  // A new duck keeps memories; the sheet can switch that off.
  capabilities: [{ id: "memory", config: {} }],
  legacyTabs: { names: {} },
  caresAbout: [],
  // A new duck answers you and no other duck; the sheet can switch either on.
  wakesOnDucks: false,
  wakesDucks: false,
  routines: [],
  limits: {
    maxTurns: 8,
    duckCallDepth: 1,
    turnTimeoutMs: 60_000,
    budgetUsd: 1,
    compaction: { reserveTokens: 20_000, keepRecentTokens: 40_000 },
  },
}

/** The draft as it was opened is the one source of truth for whether leaving would lose work. */
export type DuckEditor = {
  /** The channel that opened Add duck. Preserve it through navigation while the draft is open. */
  addToRoom?: string
  /** A new import keeps its ID without acquiring an existing duck’s memories or versions. */
  suggestedId?: string
  bundled?: true
  duckId: string
  expectedVersion: number
  draft: DuckDraft
  openedDraft: DuckDraft
}

/** Drafts contain only definition data, so their serialized document is their complete equality. */
export function hasUnsavedChanges(editor: DuckEditor): boolean {
  return JSON.stringify(editor.draft) !== JSON.stringify(editor.openedDraft)
}

/** A saved spec as the sheet edits it: the same document, copied so it can be changed. */
export function draftOf(spec: DuckSpec): DuckDraft {
  return {
    id: spec.id,
    name: spec.name,
    title: spec.title,
    description: spec.description,
    color: spec.color,
    origin: spec.origin,
    enabled: spec.enabled,
    // A duck that runs on the engine carries no driver of its own: its model names one (§3).
    driver: spec.driver === MODEL_DRIVER_ID ? undefined : spec.driver,
    instructions: spec.instructions,
    replyStyle: spec.replyStyle ?? "",
    blind: spec.blind,
    model: spec.model,
    skills: [...spec.skills],
    capabilities: spec.capabilities.map((capability) => ({
      id: capability.id,
      config: capability.config,
    })),
    legacyTabs: spec.tabs,
    caresAbout: [...spec.caresAbout],
    wakesOnDucks: spec.wakesOnDucks === true,
    wakesDucks: spec.wakesDucks === true,
    routines: spec.routines.map((routine) => ({ ...routine })),
    limits: { ...spec.limits, compaction: { ...spec.limits.compaction } },
  }
}

/** The draft as the spec `duck.save` writes, keeping the origin it was installed with (§3). */
export function specOf(draft: DuckDraft, id: string): DuckSpec {
  const replyStyle = draft.replyStyle.trim()
  return {
    id,
    name: draft.name.trim(),
    title: draft.title.trim(),
    description: draft.description.trim(),
    color: draft.color,
    origin: draft.origin,
    ...(draft.enabled === undefined ? {} : { enabled: draft.enabled }),
    ...(draft.driver === undefined ? {} : { driver: draft.driver }),
    instructions: draft.instructions,
    ...(replyStyle.length > 0 ? { replyStyle } : {}),
    ...(draft.model === undefined ? {} : { model: draft.model }),
    blind: draft.blind,
    skills: [...draft.skills],
    capabilities: draft.capabilities.map((capability) => ({
      id: capability.id,
      config: capability.config,
    })),
    caresAbout: [...draft.caresAbout],
    ...(draft.wakesOnDucks ? { wakesOnDucks: true } : {}),
    ...(draft.wakesDucks ? { wakesDucks: true } : {}),
    routines: draft.routines.map((routine) => ({ ...routine })),
    tabs: draft.legacyTabs,
    limits: {
      maxTurns: draft.limits.maxTurns > 0 ? Math.round(draft.limits.maxTurns) : 8,
      duckCallDepth: Math.max(0, Math.round(draft.limits.duckCallDepth)),
      turnTimeoutMs:
        draft.limits.turnTimeoutMs > 0 ? Math.round(draft.limits.turnTimeoutMs) : 60_000,
      budgetUsd: Math.max(0, draft.limits.budgetUsd),
      compaction: {
        reserveTokens: Math.max(0, Math.round(draft.limits.compaction.reserveTokens)),
        keepRecentTokens: Math.max(0, Math.round(draft.limits.compaction.keepRecentTokens)),
      },
    },
  }
}

export function existingDuck(spec: DuckSpec, expectedVersion: number): DuckEditor {
  const draft = draftOf(spec)
  return { duckId: spec.id, bundled: spec.bundled, expectedVersion, draft, openedDraft: structuredClone(draft) }
}

/** A conflicting definition opens as a distinct personal copy, never a change to its source. */
function personalCopy(spec: DuckSpec, ducks: readonly DuckSpec[]) {
  const ids = new Set(ducks.map((duck) => duck.id))
  const names = new Set(ducks.map((duck) => duck.name.trim().toLowerCase()))
  let { id, name } = spec
  for (let copy = 1; ids.has(id) || names.has(name.trim().toLowerCase()); copy++) {
    id = spec.id + (copy === 1 ? "-copy" : `-copy-${copy}`)
    name = spec.name + (copy === 1 ? " copy" : ` copy ${copy}`)
  }
  return { id, name }
}

export function newDuck(ducks: readonly DuckSpec[], spec?: DuckSpec, addToRoom?: string): DuckEditor {
  const draft = spec ? draftOf(spec) : structuredClone(BLANK)
  const copy = spec && personalCopy(spec, ducks)
  draft.id = ""
  draft.origin = "custom"
  if (copy) draft.name = copy.name
  return {
    duckId: "", suggestedId: copy?.id, addToRoom, expectedVersion: 0,
    draft, openedDraft: structuredClone(draft),
  }
}

/** New blank ducks use a free ID. An already opened duck always targets its original version. */
export function duckIdForSave(editor: DuckEditor, ducks: readonly DuckSpec[]): string {
  if (editor.duckId) return editor.duckId
  if (editor.suggestedId) return editor.suggestedId
  const base = editor.draft.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "duck"
  const ids = new Set(ducks.map((duck) => duck.id))
  let id = base
  for (let suffix = 2; ids.has(id); suffix++) id = `${base}-${suffix}`
  return id
}

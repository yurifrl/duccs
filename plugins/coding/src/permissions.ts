import {
  type CodingAction, type CodingConsent, type CodingEvidence, codingGrant, codingTool, type DuckSpec, type GrantAccess,
} from "@duck/contracts"

import { CodingConfigSchema, ContextConfigSchema } from "./settings"

/** The preview and host use the same field defaults. Only the host knows the winning tool source. */
export function selectionLimit(spec: Pick<DuckSpec, "blind" | "enabled" | "capabilities">) {
  if (spec.blind || spec.enabled === false) return 0
  const grant = spec.capabilities.find((item) => item.id === codingGrant("context"))
  if (!grant) return 0
  const settings = ContextConfigSchema.safeParse(grant.config ?? {})
  return settings.success && settings.data.enabled ? settings.data.maxCharacters : 0
}

export const suggestionRead = (kind: CodingConsent["kind"]) => kind === "diagnostic" ? "diagnostics" : "trap"

export function actionEnabled(spec: DuckSpec, action: CodingAction, characters = 1) {
  if (selectionLimit(spec) < characters) return false
  const permission = spec.capabilities.find((item) => item.id === codingGrant(action))
  return !!permission && !!CodingConfigSchema.safeParse(permission.config ?? {}).data?.enabled
}

export function granted(access: GrantAccess | undefined, action: CodingAction, characters = 1): boolean {
  if (!access) return false
  const grant = codingGrant(action)
  const { spec, toolSources } = access
  if (toolSources[codingTool("context")] !== codingGrant("context") || toolSources[codingTool(action)] !== grant) return false
  return actionEnabled(spec, action, characters)
}

export function canRead(access: GrantAccess | undefined, action: CodingAction, evidence: CodingEvidence): boolean {
  if (!granted(access, action, evidence.range.to - evidence.range.from)) return false
  switch (action) {
    case "buildDiagnostics": return !!evidence.buildId
    case "output":
    case "trap": return !!evidence.runId && !!evidence.buildId
    case "variables":
    case "children":
    case "stack": return !!evidence.stop
    case "memory": return !!(evidence.stop || (evidence.runId && evidence.runMemory))
    case "heap": return !!evidence.reportId
    default: return true
  }
}

/** A completed run grants only the visible subrange, never an address in another capture. */
export function withinRunMemory(evidence: CodingEvidence, read: { memoryReference: string; offset: number; count: number }) {
  const page = evidence.runMemory
  return !!evidence.runId && !!page && read.memoryReference === "linear" &&
    read.offset >= page.offset && read.offset + read.count <= page.offset + page.count
}

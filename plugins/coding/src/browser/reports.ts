import { CODING_LIMITS } from "@duck/contracts/limits"
import { executeJob } from "./assets"

export const reportLimits = {
  bytes: CODING_LIMITS.reportBytes, expandedBytes: CODING_LIMITS.expandedReportBytes,
  stacks: CODING_LIMITS.reportStacks, frames: CODING_LIMITS.reportFrames,
}
export type Format = "pprof" | "massif" | "dhat" | "memcheck"
export interface ReportInput {
  bytes: Uint8Array
  format: Format | "auto"
}

export interface Stack { frames: string[]; value: number }
export interface Metric {
  name: string
  unit: string
  total: number
  stacks: Stack[]
  snapshot?: { index: number; time: number; unit: string; peak: boolean }
}
export interface Report {
  id: string
  format: Format
  metrics: Metric[]
  period?: { name: string; unit: string; value: number }
  empty?: boolean
  errors: { kind: string; message: string; frames: string[] }[]
}

export function checkReportSize(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > reportLimits.bytes)
    throw new Error("Reports must be non-empty and at most 32 MiB")
}

/** Copy only the supplied view. Never forward an unrelated portion of its backing buffer. */
export async function readReport(
  bytes: Uint8Array, format: ReportInput["format"] = "auto", signal?: AbortSignal,
  base = new URL("./coding/", document.baseURI),
): Promise<Report> {
  signal?.throwIfAborted()
  checkReportSize(bytes)
  const input: ReportInput = { bytes: new Uint8Array(bytes), format }
  return executeJob<Report>(base, "report", input, signal ?? new AbortController().signal)
}

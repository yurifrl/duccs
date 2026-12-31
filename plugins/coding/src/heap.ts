import { CommandError } from "@duck/contracts"
import type { Report } from "./browser/reports"

export interface HeapEvidence {
  report: Report
  workload: string
  coverage: string
  provenance: string
  time?: number
  sampleRate?: number
  buildId?: string
  runId?: string
}

export const heapPageSize = 20

export function heapStatus(heap: HeapEvidence) {
  if (heap.report.empty) return "No samples were recorded"
  return heap.runId ? "Profile recorded" : "Report imported"
}

export function metricKey(item: Report["metrics"][number]) {
  return item.snapshot ? item.name + " #" + item.snapshot.index : item.name
}

/** Panels and ducks see the same stable ordering, including ties. Empty samples are unknown. */
export function heapPage(heap: HeapEvidence, metric: string, offset = 0, count = heapPageSize) {
  const item = heap.report.metrics.find((entry) => metricKey(entry) === metric)
  if (heap.report.empty || !item) throw new CommandError("unavailable", "No samples for that metric.")
  const stacks = item.stacks.slice(offset, offset + count)
  return {
    metric, unit: item.unit, total: item.total, coverage: heap.coverage,
    provenance: heap.provenance + " · " + heap.workload, stacks,
  }
}

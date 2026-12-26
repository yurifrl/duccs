import { CommandError, type ReviewAnchor, type ReviewState } from "@duck/contracts"
import type { Runs } from "./builds"
import { position } from "./diagnostics"
import type { Evidence } from "./queries"

export type Extra = "build" | "debug" | "heap" | "memory"
export interface Preview {
  intent: "ask" | "comment" | "reattach"
  root?: ReviewState
  anchor: ReviewAnchor
  evidence: Evidence
  text: string
  label: string
  options: ReturnType<typeof availableEvidence>
}

/** Remember what was offered. A later stop, build or import must never silently replace it. */
export function availableEvidence(runs: Runs, inputId: string) {
  const build = runs.output?.input.id === inputId ? runs.output.result : undefined
  const debug = build && runs.paused?.launch.build.id === build.buildId ? runs.paused : undefined
  const memory = build?.run && runs.memory?.runId === build.run.id ? runs.memory : undefined
  return { build, debug, memory, heap: runs.heap }
}

export function selectionLabel(anchor: ReviewAnchor, text: string, dirty: boolean) {
  const first = position(text, anchor.from).line + 1
  const last = position(text, anchor.to - 1).line + 1
  const lines = first === last ? "Line " + first : "Lines " + first + "–" + last
  return [anchor.path, lines, dirty ? "Unsaved" : "Saved"].join(" · ")
}

export function selectedEvidence(preview: Preview, include: ReadonlySet<Extra>, runs: Runs) {
  const { build, debug, heap, memory } = preview.options
  const evidence = { ...preview.evidence, expected: { ...preview.evidence.expected } }
  const { expected } = evidence
  const labels = [preview.label]
  const changed = () => new CommandError("stale", "The selected evidence changed. Open a new preview.")
  if (include.has("build") || include.has("debug")) {
    if (!build || runs.output?.result !== build) throw changed()
    expected.buildId = build.buildId
    if (include.has("build")) {
      evidence.build = build
      expected.runId = build.run?.id
      labels.push("Build " + build.buildId.slice(0, 8))
    }
  }
  if (include.has("debug")) {
    if (!debug || runs.paused !== debug || debug.launch.session.closed) throw changed()
    evidence.debug = debug.launch
    expected.stop = debug.state.id
    labels.push("Stop " + debug.state.id.slice(0, 8))
  }
  if (include.has("memory")) {
    if (!memory?.runId || runs.memory !== memory || runs.completed?.runId !== memory.runId) throw changed()
    evidence.memory = memory
    expected.runId = memory.runId
    expected.runMemory = { offset: memory.offset, count: memory.bytes.length }
    labels.push(memory.bytes.length + " bytes at 0x" + memory.offset.toString(16))
  }
  if (include.has("heap")) {
    if (!heap || heap !== runs.heap) throw changed()
    evidence.heap = heap
    expected.reportId = heap.report.id
    labels.push("Heap " + heap.report.id.slice(0, 8))
  }
  return { evidence, label: labels.join(" · ") }
}

import type { Metric, Stack } from "../reports"
import { count, frame, limitFrames, limitStacks, metric, type Parsed } from "./values"

function* records(text: string) {
  for (const [line] of text.matchAll(/[^\r\n]+/g))
    if (!line.startsWith("#") && !line.startsWith("desc:") && !line.startsWith("cmd:")) yield line
}

export function massif(text: string): Parsed {
  const lines = records(text)
  const unit = lines.next().value?.match(/^time_unit:\s*(B|ms|i)$/)?.[1]
  if (!unit) throw new Error("Invalid Massif time unit")
  const next = (name: string) => {
    const line = lines.next().value
    if (!line?.startsWith(name + "=")) throw new Error("Missing Massif field " + name)
    return line.slice(name.length + 1)
  }
  const metrics: Metric[] = []
  let stackCount = 0
  function readNode(depth: number, parents: string[], stacks: Stack[]): number {
    limitFrames(depth)
    const match = lines.next().value?.match(/^( *)n(\d+): (\d+) (.+)$/)
    if (!match || match[1].length !== depth) throw new Error("Malformed Massif tree")
    const children = count(match[2])
    const value = count(match[3])
    const frames = depth ? [...parents, frame(match[4])] : parents
    if (children) {
      let sum = 0
      for (let child = 0; child < children; child++) sum += readNode(depth + 1, frames, stacks)
      if (sum !== value) throw new Error("Massif child totals disagree")
    } else if (depth) {
      limitStacks(++stackCount)
      stacks.push({ frames, value })
    }
    return value
  }
  for (const line of lines) {
    const index = count(line.match(/^snapshot=(\d+)$/)?.[1])
    if (index !== metrics.length / 3) throw new Error("Invalid Massif snapshot sequence")
    limitStacks(index + 1)
    const time = count(next("time"))
    const bytes = count(next("mem_heap_B"))
    const overhead = count(next("mem_heap_extra_B"))
    const stackBytes = count(next("mem_stacks_B"))
    const tree = next("heap_tree")
    const snapshot = { index, time, unit, peak: tree === "peak" }
    const stacks: Stack[] = []
    if (!["peak", "detailed", "empty"].includes(tree)) throw new Error("Unknown Massif tree")
    if (tree !== "empty" && readNode(0, [], stacks) !== bytes) throw new Error("Massif snapshot total disagrees")
    metrics.push(
      { ...metric("Live heap", "bytes", stacks), snapshot, total: bytes },
      { name: "Heap overhead", unit: "bytes", total: overhead, stacks: [], snapshot },
      { name: "Stacks", unit: "bytes", total: stackBytes, stacks: [], snapshot },
    )
  }
  if (!metrics.length) throw new Error("Missing Massif snapshots")
  // Show the recorded peak first. With no declared peak select the last snapshot.
  const selected = metrics.findIndex(m => m.snapshot?.peak)
  const first = selected < 0 ? metrics.length - 3 : selected
  return { metrics: [...metrics.slice(first, first + 3), ...metrics.slice(0, first), ...metrics.slice(first + 3)] }
}

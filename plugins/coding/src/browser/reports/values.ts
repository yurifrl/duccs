import { reportLimits, type Metric, type Report, type Stack } from "../reports"

export type Parsed = Pick<Report, "metrics"> & Partial<Pick<Report, "errors" | "period" | "empty">>

export function count(input: unknown): number {
  if (typeof input === "string" && /^\d+$/.test(input) || typeof input === "bigint") input = Number(input)
  if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 0) throw new Error("Invalid report count")
  return input
}

export function limitStacks(length: number) {
  if (length > reportLimits.stacks) throw new Error("Report exceeds 100,000 stacks")
}

export function limitFrames(length: number) {
  if (length > reportLimits.frames) throw new Error("Stack exceeds 256 frames")
}

export function frame(text: string) {
  if (!text || typeof text !== "string") throw new Error("Missing stack frame")
  return text.replace(/^0x[0-9a-f]+:\s+/i, "")
}

const byFile = new Intl.Collator("en", { numeric: true })
function order(stack: Stack) {
  const path = stack.frames.find(text => /\(.+:\d+\)$/.test(text))?.match(/\((.+:\d+)\)$/)?.[1]
  return [path ? "0" + path : "1", ...stack.frames].join("\n")
}

/** One invocation per exact metric, unit and snapshot. Never combine per-site maxima. */
export function metric(name: string, unit: string, samples: Stack[]): Metric {
  if (!name || !unit) throw new Error("Unlabeled metric")
  limitStacks(samples.length)
  const groups = new Map<string, Stack>()
  let total = 0
  for (const { frames, value } of samples) {
    limitFrames(frames.length)
    total = count(total + count(value))
    if (!value) continue
    const key = JSON.stringify(frames)
    const previous = groups.get(key)
    if (previous) previous.value += value
    else groups.set(key, { frames, value })
  }
  const stacks = [...groups.values()].sort((a, b) => b.value - a.value || byFile.compare(order(a), order(b)))
  return { name, unit, total, stacks }
}

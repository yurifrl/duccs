/** Preserve acquisition order for reports. Compute the median and nearest-rank
 * p95 on a copy, so cold and warm outliers can be traced to the right run. */
export function distribution(samples: number[]) {
  if (!samples.length || !samples.every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error("Expected non-empty, finite and nonnegative samples")
  }
  const ordered = samples.toSorted((a, b) => a - b)
  const middle = Math.floor(ordered.length / 2)
  const median = ordered.length % 2 ? ordered[middle]! : (ordered[middle - 1]! + ordered[middle]!) / 2
  return { samples, median, p95: ordered[Math.ceil(ordered.length * 0.95) - 1]! }
}

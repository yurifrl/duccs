import { MAX_TOOL_OUTPUT_BYTES } from "./limits"

const BYTES = new TextEncoder()

/**
 * How a cut tool output reads: the words that fit, then one line naming the limit and how much
 * there really was. `prefix` is the first `maxBytes` bytes, so a character the cut broke goes.
 */
export function cutOutput(prefix: string, maxBytes: number, totalBytes: number): string {
  const whole = prefix.endsWith("\uFFFD") ? prefix.slice(0, -1) : prefix
  return `${whole}\n[output truncated at ${maxBytes} bytes of ${totalBytes}]`
}

/**
 * Cuts a tool's output to `maxBytes` UTF-8 bytes at a character boundary and says so, so a
 * shell that prints a megabyte costs a bounded transcript instead of the turn's whole budget.
 */
export function bounded(text: string, maxBytes: number = MAX_TOOL_OUTPUT_BYTES): string {
  const bytes = BYTES.encode(text)
  if (bytes.byteLength <= maxBytes) return text
  return cutOutput(new TextDecoder().decode(bytes.subarray(0, maxBytes)), maxBytes, bytes.byteLength)
}

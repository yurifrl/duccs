import { cutOutput, MAX_TOOL_OUTPUT_BYTES } from "@duck/contracts"

/** One stream as text, and whether it was longer than the limit it was read under. */
export interface Captured {
  text: string
  truncated: boolean
}

/**
 * Reads one process stream, keeping at most `maxBytes` of it and draining the rest: a command
 * that prints a gigabyte costs bounded memory as well as a bounded transcript, and the pipe never
 * fills with output nobody reads (§7).
 */
export async function capture(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number = MAX_TOOL_OUTPUT_BYTES,
): Promise<Captured> {
  const decoder = new TextDecoder()
  let text = ""
  let keptBytes = 0
  let totalBytes = 0
  for await (const chunk of stream) {
    totalBytes += chunk.byteLength
    if (keptBytes === maxBytes) continue
    const room = maxBytes - keptBytes
    const kept = chunk.byteLength <= room ? chunk : chunk.subarray(0, room)
    keptBytes += kept.byteLength
    text += decoder.decode(kept, { stream: true })
  }
  text += decoder.decode()

  if (totalBytes <= keptBytes) return { text, truncated: false }
  return { text: cutOutput(text, maxBytes, totalBytes), truncated: true }
}

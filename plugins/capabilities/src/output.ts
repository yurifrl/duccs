import { MAX_TOOL_OUTPUT_BYTES } from "@duck/contracts"


/** The one line a cut output ends with, naming the limit and how much there really was. */
function marker(maxBytes: number, totalBytes: number): string {
  return `\n[output truncated at ${maxBytes} bytes of ${totalBytes}]`
}

/** `text` without the U+FFFD a cut multibyte character leaves at its tail. */
function withoutBrokenTail(text: string): string {
  return text.endsWith("\uFFFD") ? text.slice(0, -1) : text
}

/**
 * Cuts a tool's output to `maxBytes` UTF-8 bytes at a character boundary and says so, so a
 * shell that prints a megabyte costs a bounded transcript instead of the turn's whole budget.
 */
export function bounded(text: string, maxBytes: number = MAX_TOOL_OUTPUT_BYTES): string {
  const bytes = Buffer.byteLength(text, "utf8")
  if (bytes <= maxBytes) return text

  const cut = Buffer.from(text, "utf8").subarray(0, maxBytes).toString("utf8")
  return `${withoutBrokenTail(cut)}${marker(maxBytes, bytes)}`
}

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
  return { text: `${withoutBrokenTail(text)}${marker(maxBytes, totalBytes)}`, truncated: true }
}

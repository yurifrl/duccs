import { CODING_LIMITS, CommandError } from "@duck/contracts"
import type { DebugSession } from "./browser/provider"

export interface CompletedMemory {
  runId: string
  capturedAt: number
  buffer: ArrayBuffer
}

export type MemoryPage = ({ stop: string; runId?: never } | { runId: string; stop?: never }) & {
  capturedAt: number
  reference: string
  offset: number
  bytes: readonly (number | null)[]
}

function validatePage(offset: number, count: number, size: number) {
  if (!Number.isSafeInteger(count) || count < 1 || count > CODING_LIMITS.memoryBytes ||
      !Number.isSafeInteger(offset) || offset < 0 || offset + count > size) {
    throw new CommandError("invalid", "The requested range is outside the available memory.")
  }
}

export function completedPage(memory: CompletedMemory, offset: number, count: number): MemoryPage {
  const { buffer, capturedAt, runId } = memory
  validatePage(offset, count, buffer.byteLength)
  return { runId, capturedAt, offset, reference: "linear", bytes: Array.from(new Uint8Array(buffer, offset, count)) }
}

export async function memoryPage(session: DebugSession, stop: string, reference: string, offset: number, count: number) {
  const current = () => {
    const state = session.state
    if (state.kind !== "stopped" || state.id !== stop) throw new CommandError("stale", "The program has moved.")
  }
  validatePage(offset, count, CODING_LIMITS.guestMemoryBytes)
  current()
  const data = await session.readMemory(reference, offset, count)
  current()
  return { stop, reference, offset, capturedAt: Date.now(), bytes: Array.from(data) } satisfies MemoryPage
}

export function hex(bytes: MemoryPage["bytes"]) {
  return bytes.map((byte) => byte === null ? "??" : byte.toString(16).padStart(2, "0")).join(" ")
}

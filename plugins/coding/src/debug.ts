import { CommandError } from "@duck/contracts"
import type { BrowserJobs } from "./browser/jobs"
import type { DebugSession } from "./browser/provider"

export type Launched = Awaited<ReturnType<BrowserJobs["debug"]>>
export type DebugStop = Extract<DebugSession["state"], { kind: "stopped" }>
export type Value = Awaited<ReturnType<DebugSession["inspect"]>>[number]

export function stopped(launch: Launched, stopId: string) {
  const state = launch.session.state
  if (state.kind !== "stopped" || state.id !== stopId) throw new CommandError("stale", "The program has moved.")
  return state
}

/** Only a full path in this exact build's source table can authorize navigation. */
export function framesOf(launch: Launched, stop: DebugStop) {
  const { input } = launch.build
  return stop.frames.map((frame) => {
    const file = input.files.find(({ path }) =>
      frame.source?.path === "/workspace/" + path)
    return { id: frame.id, name: frame.name, line: frame.line, ...(file && { path: file.path }) }
  })
}

export function variable({ name, type, value, variablesReference, memoryReference }: Value) {
  return { name, type, value, variablesReference, memoryReference }
}

import type { ProfileResult } from "./allocations"
import type { Compilation } from "./compilers"
import type { ProgramInput, ProgramResult } from "./run"
import { sha256Hex } from "@wasm-idle/llvm-core/debug"
import { languageSession, type Method, type Position } from "../language"
import { executeJob, localBase } from "./assets"
import { launch, type Breakpoint } from "./lldb"
import { project, type BrowserInput } from "./project"

export type { BrowserInput } from "./project"
export type { Step, Breakpoint } from "./lldb"
export type DebugSession = Awaited<ReturnType<typeof launch>>
export interface BrowserBuild extends Compilation {
  id: string
  input: BrowserInput
  debug: boolean
  digest?: string
}

export function createBrowserProvider(base: URL) {
  localBase(base)
  const lifetime = new AbortController()
  const session = languageSession(base)
  const signal = (caller?: AbortSignal) => caller ? AbortSignal.any([lifetime.signal, caller]) : lifetime.signal
  let active: Promise<DebugSession> | undefined
  let starting = false

  function language(input: BrowserInput, method: Method, position: Position, caller?: AbortSignal) {
    return session.query(input, method, position, signal(caller))
  }

  async function build(input: BrowserInput, debug: boolean, caller?: AbortSignal): Promise<BrowserBuild> {
    const { snapshot } = project(input)
    const result = await executeJob<Compilation>(base, "build", { input: snapshot, debug }, signal(caller))
    const digest = result.artifact ? await sha256Hex(result.artifact.bytes) : undefined
    return { ...result, input: snapshot, debug, digest, id: crypto.randomUUID() }
  }
  async function check(input: BrowserInput, caller?: AbortSignal) {
    const { snapshot } = project(input)
    return executeJob<Compilation>(base, "build", { input: snapshot, debug: false, checkOnly: true }, signal(caller))
  }
  async function checkedArtifact(build: BrowserBuild) {
    if (!build.success || !build.artifact) throw new Error("A successful build is required")
    // Keep the bytes immutable across the asynchronous digest and worker handoff.
    const source = build.artifact.bytes
    const bytes = Uint8Array.from(source instanceof Uint8Array ? source : new Uint8Array(source))
    const artifact = { ...build.artifact, bytes, wasm: undefined }
    const digest = build.digest
    if (!digest || await sha256Hex(bytes) !== digest) throw new Error("Module changed after build")
    return artifact
  }
  async function run(build: BrowserBuild, caller?: AbortSignal, input?: ProgramInput) {
    if (build.debug) throw new Error("A verified plain build is required")
    const invocation = input && { args: [...input.args], stdin: input.stdin, programName: build.input.entry }
    return executeJob<ProgramResult>(base, "run", { artifact: await checkedArtifact(build), invocation }, signal(caller))
  }
  async function debug(build: BrowserBuild, breakpoint: Breakpoint, caller?: AbortSignal) {
    if (starting) throw new Error("A debug session is starting")
    starting = true
    try {
      if (active) {
        const previous = await active
        if (!previous.closed) throw new Error("Close the current debug session first")
        await previous.dispose()
      }
      const deadline = signal(caller)
      deadline.throwIfAborted()
      active = launch(base, build, breakpoint, deadline)
      try { return await active } catch (error) {
        active = undefined
        throw error
      }
    } finally { starting = false }
  }
  async function profile(build: BrowserBuild, sampleRate: number, caller?: AbortSignal) {
    const { bytes } = await checkedArtifact(build)
    const runId = crypto.randomUUID()
    const result = await executeJob<ProfileResult>(base, "allocations", { bytes, sampleRate }, signal(caller))
    return { ...result, runId, buildId: build.id }
  }
  async function dispose() {
    lifetime.abort()
    session.dispose()
    await active?.then(value => value.dispose(), () => {})
  }
  return { language, check, build, run, debug, profile, dispose }
}

import { CODING_LIMITS, type CodingDiagnostic } from "@duck/contracts"

import type { BrowserJobs } from "./browser/jobs"
import type { BrowserBuild, Breakpoint, Step } from "./browser/provider"
import type { CapturedProject } from "./browser/project"
import { reportLimits } from "./browser/reports"
import { type DebugStop, framesOf, type Launched, stopped, type Value } from "./debug"
import { buildDiagnostics } from "./diagnostics"
import { type HeapEvidence, heapStatus } from "./heap"
import { completedPage, type CompletedMemory, memoryPage, type MemoryPage } from "./memory"
import type { BuildResult } from "./queries"

export type Job = "Build" | "Run" | "Debug" | "Profile"
interface Task { name: string; controller: AbortController }
interface Output {
  build: BrowserBuild
  result: BuildResult
  input: CapturedProject
}

interface Paused {
  launch: Launched
  state: DebugStop
  frameId?: number
  locals: Value[]
  children: Map<number, Value[]>
}

function failure(error: unknown) {
  return error instanceof Error ? error.message : "The browser tool failed."
}

/** One project's explicit jobs. Completion always writes to the input that started the job. */
export class Runs {
  task?: Task
  status = "Ready"
  error?: string
  output?: Output
  paused?: Paused
  memory?: MemoryPage
  completed?: CompletedMemory
  heap?: HeapEvidence
  breakpoint?: Breakpoint
  private active?: Launched
  private pending?: AbortController

  constructor(
    private readonly jobs: BrowserJobs,
    private readonly capture: (signal: AbortSignal) => Promise<CapturedProject>,
    private readonly changed: () => void,
    private readonly onCheck: (input: CapturedProject, diagnostics: CodingDiagnostic[]) => void,
    private readonly onStop: (input: CapturedProject, result: BuildResult) => void,
  ) {}

  cancel() {
    this.task?.controller.abort()
  }

  async close() {
    this.cancel()
    this.completed = undefined
    await this.closeDebugger()
  }

  async closeDebugger() {
    this.pending?.abort()
    const launch = this.active
    if (this.paused && launch?.session.state.kind === "stopped") this.status = "Debugger stopped"
    this.active = undefined
    this.paused = undefined
    this.changed()
    await launch?.close()
  }

  private async perform(name: string, job: (signal: AbortSignal) => Promise<void>) {
    if (this.task) return
    this.error = undefined
    this.task = { name, controller: new AbortController() }
    const { signal } = this.task.controller
    this.status = name + "…"
    this.changed()
    try {
      await job(signal)
      signal.throwIfAborted()
    } catch (error) {
      if (this.active?.session.closed || signal.aborted && this.active && !this.paused) await this.closeDebugger()
      this.status = signal.aborted ? "Cancelled" : name + " failed"
      this.error = signal.aborted ? undefined : failure(error)
    } finally {
      this.task = undefined
      this.changed()
    }
  }

  start(job: Job, sampleRate = 1) {
    return this.perform(job, async (signal) => {
      if (this.active) throw new Error("Stop the current debug session before launching a new job.")
      const input = await this.capture(signal)
      const debug = job === "Debug"
      const breakpoint = this.breakpoint
      if (debug && !breakpoint) throw new Error("Choose a source line or function first.")
      const build = await this.jobs.build(input, debug, signal)
      signal.throwIfAborted()
      const diagnostics = buildDiagnostics(input, build)
      const result: BuildResult = { inputId: input.id, buildId: build.id, diagnostics }
      this.completed = undefined
      this.output = { build, result, input }
      this.onCheck(input, diagnostics)
      this.status = build.success ? "Built" : "Compilation failed"
      this.changed()
      if (!build.success || job === "Build") return

      this.status = job + "…"
      this.changed()
      if (job === "Debug" && breakpoint) {
        const launch = await this.jobs.debug(build, breakpoint, signal)
        this.active = launch
        signal.throwIfAborted()
        await this.inspectStop(launch)
      } else if (job === "Profile") {
        const profile = await this.jobs.profile(build, sampleRate, signal)
        const report = await this.jobs.report(profile.bytes, signal)
        signal.throwIfAborted()
        this.heap = {
          report, sampleRate, time: profile.capturedAt, buildId: build.id, runId: profile.runId,
          coverage: profile.allocators.join(", ") + " · private arenas and wrappers may be missed",
          workload: input.entry, provenance: "Browser · Wasm " + build.digest?.slice(0, 12) +
            (sampleRate === 1 ? " · unsampled" : " · sample rate " + sampleRate),
        }
        this.output.result = { ...result, run: { id: profile.runId, ...profile.output } }
        this.status = heapStatus(this.heap)
      } else {
        const { memory, capturedAt, ...run } = await this.jobs.execute(build, signal)
        signal.throwIfAborted()
        const id = crypto.randomUUID()
        if (memory) this.completed = { runId: id, buffer: memory, capturedAt }
        this.output.result = { ...result, run: { id, ...run } }
        this.status = run.trap ? "Runtime trap" : "Exited " + run.exitCode
        this.onStop(input, this.output.result)
      }
    })
  }

  importReport(file: File) {
    return this.perform("Import", async (signal) => {
      if (file.size > reportLimits.bytes) throw new Error("Choose a report no larger than 32 MiB.")
      const report = await this.jobs.report(new Uint8Array(await file.arrayBuffer()), signal)
      signal.throwIfAborted()
      this.heap = {
        report, workload: file.name, coverage: "As reported by the collector",
        provenance: "Imported " + report.format + " · " + report.id.slice(0, 12) + " · source unverified",
      }
      this.status = heapStatus(this.heap)
    })
  }

  private async inspectStop(launch: Launched) {
    if (this.active !== launch || !this.output) return
    const state = launch.session.state
    const { result, input } = this.output
    if (state.kind === "exited") {
      this.output.result = { ...result, run: { id: launch.session.id, ...state } }
      this.status = state.exitCode === null ? "Exit status unavailable" : "Exited " + state.exitCode
      this.onStop(input, this.output.result)
      await this.closeDebugger()
      return
    }
    const frames = framesOf(launch, state)
    const frame = frames.find((item) => item.path) ?? frames[0]
    const paused = { launch, state, frameId: frame?.id, locals: [], children: new Map() }
    this.paused = paused
    this.status = "Stopped · " + (state.description || state.reason)
    if (state.reason === "exception") {
      this.output.result = {
        ...result, run: { id: launch.session.id, trap: frames, stdout: "", stderr: state.description ?? state.reason, exitCode: null },
      }
      this.onStop(input, this.output.result)
    }
    this.changed()
    if (frame) await this.selectFrame(frame.id)
  }

  step(command: Step) {
    return this.perform(command, async (signal) => {
      const launch = this.active
      if (!launch || !this.paused) throw new Error("There is no live stop.")
      this.paused = undefined
      this.changed()
      const abort = () => { void this.closeDebugger() }
      signal.addEventListener("abort", abort, { once: true })
      try {
        await launch.session.step(command)
        await this.inspectStop(launch)
      } finally { signal.removeEventListener("abort", abort) }
    })
  }

  private async inspect<T>(read: (pause: Paused) => Promise<T>, accept: (pause: Paused, value: T) => void) {
    const paused = this.paused
    if (!paused) return
    this.pending?.abort()
    const control = new AbortController()
    this.pending = control
    const timeout = setTimeout(() => {
      if (this.paused === paused) {
        this.error = "Inspection timed out."
        void this.closeDebugger()
      }
    }, CODING_LIMITS.inspectionMs)
    try {
      const value = await read(paused)
      if (this.paused !== paused || control.signal.aborted) return
      stopped(paused.launch, paused.state.id)
      accept(paused, value)
      this.error = undefined
    } catch (error) {
      if (this.paused !== paused || control.signal.aborted) return
      this.error = failure(error)
      if (paused.launch.session.closed) await this.closeDebugger()
    } finally {
      clearTimeout(timeout)
      this.changed()
    }
  }

  selectFrame(id: number) {
    return this.inspect((pause) => pause.launch.session.inspect(id), (pause, locals) => {
      pause.frameId = id
      pause.locals = locals
      pause.children.clear()
    })
  }

  expand(reference: number) {
    return this.inspect((pause) => pause.launch.session.children(reference), (pause, values) => {
      pause.children.set(reference, values)
    })
  }

  readCompleted(offset: number, count: number) {
    if (!this.completed) return
    try {
      this.memory = completedPage(this.completed, offset, count)
      this.error = undefined
    } catch (error) {
      this.error = failure(error)
    }
    this.changed()
  }

  readMemory(reference: string, offset: number, count: number) {
    return this.inspect((pause) => memoryPage(pause.launch.session, pause.state.id, reference, offset, count),
      (_, page) => { this.memory = page })
  }
}

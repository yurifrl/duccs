import {
  type CodingDiagnostic, type CodingEvidence, type CodingRead, codingReads, CommandError,
} from "@duck/contracts"

import type { BrowserJobs } from "./browser/jobs"
import type { CapturedProject } from "./browser/project"
import { framesOf, type Launched, stopped, variable } from "./debug"
import { description, diagnostics, locations, position } from "./diagnostics"
import { heapPage, type HeapEvidence } from "./heap"
import { memoryPage, type MemoryPage } from "./memory"
import { withinRunMemory } from "./permissions"

export interface BuildResult {
  inputId: string
  buildId: string
  diagnostics: CodingDiagnostic[]
  run?: {
    id: string
    stdout: string
    stderr: string
    exitCode: number | null
    trap?: ReturnType<typeof framesOf>
  }
}

export interface Evidence {
  expected: CodingEvidence
  project: CapturedProject
  diagnostics?: CodingDiagnostic[]
  build?: BuildResult
  debug?: Launched
  heap?: HeapEvidence
  memory?: MemoryPage
}

function unavailable(): never {
  throw new CommandError("unavailable", "No matching evidence was shared for this action.")
}

function page<T>(items: readonly T[], { offset = 0, count = 20 }: { offset?: number; count?: number }) {
  return items.slice(offset, offset + count)
}

/** Read only a pinned input. No query can build, run, resume, evaluate an expression or browse another path. */
export async function queryEvidence(
  jobs: Pick<BrowserJobs, "language">, shared: Evidence, action: CodingRead, raw: unknown, signal: AbortSignal,
) {
  signal.throwIfAborted()
  const { expected, project, debug, build, heap } = shared
  const { path, fileId, inputId, revision, range, buildId, runId, stop, reportId } = expected
  const source = project.sources.find((source) => source.path === path)
  const text = project.files.find((file) => file.path === path)?.content
  if (project.id !== inputId || source?.fileId !== fileId || source.revision !== revision ||
    !text || range.from < 0 || range.to <= range.from || range.to > text.length) {
    throw new CommandError("stale", "This selection is no longer available.")
  }
  const read = async () => {
    switch (action) {
      case "context": return { text: text.slice(range.from, range.to), range }
      case "hover":
      case "definition":
      case "references":
      case "diagnostics": {
        if (action === "diagnostics" && shared.diagnostics) {
          return { diagnostics: page(shared.diagnostics, codingReads.diagnostics.args.parse(raw)) }
        }
        const input = path === project.entry ? project : { ...project, entry: path }
        const result = await jobs.language(input, action, position(text, range.from), signal)
        if (action === "hover") return { description: description(result) }
        if (action === "diagnostics") {
          return { diagnostics: page(diagnostics(input, result), codingReads.diagnostics.args.parse(raw)) }
        }
        return { locations: page(locations(input, result), codingReads.references.args.parse(raw)) }
      }
      case "buildDiagnostics":
      case "output":
      case "trap": {
        if (!build || build.buildId !== buildId || build.inputId !== inputId) return unavailable()
        if (action === "buildDiagnostics") {
          return { diagnostics: page(build.diagnostics, codingReads.buildDiagnostics.args.parse(raw)) }
        }
        const run = build.run
        if (!run || run.id !== runId) return unavailable()
        if (action === "trap") return run.trap ? { frames: run.trap.slice(0, 100) } : unavailable()
        return { stdout: run.stdout, stderr: run.stderr, exitCode: run.exitCode }
      }
      case "heap": {
        if (!heap || heap.report.id !== reportId) return unavailable()
        const { metric, offset, count } = codingReads.heap.args.parse(raw)
        return heapPage(heap, metric, offset, count)
      }
      case "stack":
      case "variables":
      case "children":
      case "memory": {
        if (action === "memory" && shared.memory && expected.runMemory) {
          const { bytes, reference, offset: start } = shared.memory
          const read = codingReads.memory.args.parse(raw)
          const { offset, count, memoryReference } = read
          if (!withinRunMemory(expected, read) || shared.memory.runId !== runId || reference !== memoryReference ||
            expected.runMemory.offset !== start || expected.runMemory.count !== bytes.length) return unavailable()
          return { bytes: bytes.slice(offset - start, offset - start + count) }
        }
        if (!debug || !stop || debug.build.input.id !== inputId || debug.build.id !== buildId) return unavailable()
        const state = stopped(debug, stop)
        if (action === "stack") return { frames: page(framesOf(debug, state), codingReads.stack.args.parse(raw)) }
        if (action === "memory") {
          const { memoryReference, offset, count } = codingReads.memory.args.parse(raw)
          return { bytes: (await memoryPage(debug.session, stop, memoryReference, offset, count)).bytes }
        }
        const args = codingReads[action].args.parse(raw)
        const values = "variablesReference" in args
          ? await debug.session.children(args.variablesReference)
          : await debug.session.inspect(args.frameId)
        stopped(debug, stop)
        return { variables: page(values, args).map(variable) }
      }
    }
  }
  const schema = codingReads[action]
  if (!schema.args.safeParse(raw).success) throw new CommandError("invalid", "Invalid query.")
  const result = await read()
  signal.throwIfAborted()
  const parsed = schema.result.safeParse(result)
  if (!parsed.success) throw new CommandError("invalid", "The tool returned an unsupported response.")
  return parsed.data
}

import { CODING_LIMITS } from "@duck/contracts"
import {
  createBrowserLldbSession, parseDebugRuntimeManifest, type DebugMemory, type DebugScope,
  type DebugStackFrame, type DebugVariable, type ResolvedBreakpoint,
} from "@wasm-idle/llvm-core/debug"
import { guestLimits, requireDebugSupport, worker } from "./assets"
import { installedTool } from "./compilers"
import type { BrowserBuild } from "./provider"

export type Breakpoint = { path: string; line: number } | { name: string }
export type Step = "stepIn" | "next" | "stepOut" | "continue"
interface Stop { kind: "stopped"; id: string; threadId: number; reason: string; description?: string; frames: DebugStackFrame[] }
interface Exit { kind: "exited"; exitCode: number | null; stdout: string; stderr: string }
type State = Stop | Exit
type Outcome = Omit<Stop, "frames"> | Exit | Error

/** WAMR pauses at proc_exit before the target worker delivers its real status.
 * The pinned LLDB reports the same exceptionId for traps and exits. Resume only
 * this exact stop once, within the caller's existing launch or step deadline. */
export async function targetEvent(
  pending: Promise<Outcome>, signal: AbortSignal, resume: (threadId: number) => Promise<Outcome>,
) {
  let event = await pending
  signal.throwIfAborted()
  if (!(event instanceof Error) && event.kind === "stopped" &&
    event.reason === "exception" && event.description === "Exception: wasi proc exit") {
    event = await resume(event.threadId)
    signal.throwIfAborted()
  }
  if (event instanceof Error) throw event
  return event
}

export function memoryData(result: DebugMemory, count: number): (number | null)[] {
  const gap = result.unreadableBytes ?? 0
  const encoded = result.data ?? ""
  if (!Number.isSafeInteger(gap) || gap < 0 || gap > count || encoded.length > 4 * Math.ceil(count / 3))
    throw new Error("Invalid memory reply")
  const data = Array.from(atob(encoded), char => char.charCodeAt(0))
  if (data.length + gap !== count) throw new Error("Incomplete memory read")
  return [...data, ...Array<null>(gap).fill(null)]
}

export async function launch(base: URL, build: BrowserBuild, breakpoint: Breakpoint, signal: AbortSignal) {
  signal.throwIfAborted()
  requireDebugSupport()
  if ("name" in breakpoint ? !breakpoint.name.trim() : !Number.isSafeInteger(breakpoint.line) || breakpoint.line < 1)
    throw new Error("Invalid breakpoint")
  const { artifact, input, digest } = build
  const dwarf = artifact?.debug
  if (!build.success || !build.debug || !artifact || !dwarf || dwarf.kind !== "dwarf" || !digest || dwarf.moduleSha256 !== digest)
    throw new Error("A matching DWARF build is required")
  const debugPath = (path: string) => `/workspace/${artifact.sourcePaths?.[path] ?? path}` as const
  const sources = input.files.map(({ path, content }) => {
    const sourcePath = debugPath(path)
    const source = dwarf.files.find(file => file.path === sourcePath)
    // createBrowserLldbSession recomputes and verifies both hashes at initialization.
    if (!source?.contentSha256) throw new Error("Source missing from the compiled debug module")
    return { path: sourcePath, content, contentSha256: source.contentSha256 }
  })
  const path = "path" in breakpoint ? debugPath(breakpoint.path) : undefined
  if (path && !sources.some(file => file.path === path)) throw new Error("Breakpoint is outside the build")
  const { base: root, fetchImpl } = await installedTool(new URL("tools/", base), "wasm-debug-private", signal)
  const response = await fetchImpl(new URL("runtime-manifest.v2.json", root), { signal })
  const manifest = parseDebugRuntimeManifest(await response.json())
  if (manifest.debugger.transport !== "message-port-jspi-v1") throw new Error("Unsupported LLDB transport")
  let pending = Promise.withResolvers<Outcome>()
  let state: State | undefined
  let outputBytes = 0
  const output = { stdout: "", stderr: "" }
  const live = new AbortController()
  const lifecycle = AbortSignal.any([live.signal, signal])
  lifecycle.throwIfAborted()
  const session = createBrowserLldbSession({
    manifest, runtimeBaseUrl: root, fetchImpl, persistentCache: false,
    module: artifact.bytes, moduleSha256: digest, sources,
    breakpoints: "line" in breakpoint && path ? [{ source: { path }, lines: [breakpoint.line] }] : [],
    launch: { program: "/workspace/program.wasm", stopOnEntry: "name" in breakpoint },
    requestTimeoutMs: CODING_LIMITS.inspectionMs,
    workerFactory: kind => worker(base, kind),
    onOutput(channel, data) {
      outputBytes += new TextEncoder().encode(data).length
      if (outputBytes > guestLimits.maxOutputBytes) return live.abort(new Error("Debug output limit exceeded"))
      output[channel] += data
    },
    onLifecycle(event) {
      if (event.type === "worker-error") live.abort(new Error(event.message))
      else pending.resolve({ kind: "exited", exitCode: event.exitCode, ...output })
    },
  })
  const unsubscribe = session.onEvent(event => {
    if (event.event !== "stopped" || lifecycle.aborted) return
    const stop = event.body as { threadId: number; reason: string; description?: string }
    pending.resolve({
      kind: "stopped", id: crypto.randomUUID(), threadId: stop.threadId,
      reason: stop.reason, description: stop.description,
    })
  })
  const dispose = () => {
    live.abort(new Error("Debug session closed"))
    return session.dispose()
  }
  lifecycle.addEventListener("abort", () => {
    unsubscribe()
    pending.resolve(lifecycle.reason)
    void session.dispose()
  }, { once: true })

  // A Zig slice exposes a descriptor, then a ptr child, then the first
  // element. Only the last address is the requested data. Carry its bound.
  const handles = new Map<number, "slice" | number | undefined>()
  const memory = new Map<string, number>()
  async function resume(command: Step, threadId: number) {
    pending = Promise.withResolvers<Outcome>()
    await session.request(command, { threadId })
    return pending.promise
  }
  async function observe(event: Promise<Outcome>): Promise<State> {
    const outcome = await targetEvent(event, lifecycle, id => resume("continue", id))
    if (outcome.kind === "exited") return state = outcome
    const { stackFrames } = await session.request<{ stackFrames: DebugStackFrame[] }>(
      "stackTrace", { threadId: outcome.threadId, startFrame: 0, levels: 256 })
    lifecycle.throwIfAborted()
    const frames = stackFrames.map(frame => {
      const source = input.files.find(file => debugPath(file.path) === frame.source?.path)
      return source ? { ...frame, source: { ...frame.source, path: "/workspace/" + source.path } } : frame
    })
    return state = { ...outcome, frames }
  }
  function stopped() {
    lifecycle.throwIfAborted()
    if (!state || state.kind !== "stopped") throw new Error("This stop has expired")
    return state
  }
  function checkStop(stop: Stop) {
    if (stopped() !== stop) throw new Error("This stop has expired")
  }
  async function step(command: Step) {
    if (!["continue", "next", "stepIn", "stepOut"].includes(command)) throw new Error("Invalid debug command")
    const { threadId } = stopped()
    state = undefined
    handles.clear()
    memory.clear()
    const timeout = setTimeout(() => live.abort(new Error("Debug command timed out")), CODING_LIMITS.inspectionMs)
    try {
      return await observe(resume(command, threadId))
    } catch (error) {
      await dispose()
      throw error
    } finally { clearTimeout(timeout) }
  }
  async function variables(variablesReference: number) {
    const stop = stopped()
    const { variables } = await session.request<{ variables: DebugVariable[] }>(
      "variables", { variablesReference, start: 0, count: 256 })
    checkStop(stop)
    const parent = handles.get(variablesReference)
    const length = parent === "slice" ? Number(variables.find(v => v.name === "len")?.value) : undefined
    if (length !== undefined && (!Number.isSafeInteger(length) || length < 0 || length > guestLimits.maxWasmMemoryBytes))
      throw new Error("Unavailable slice length")
    return variables.map(variable => {
      const slice = input.language === "zig" && /^\[\](?:const )?u8$/.test(variable.type ?? "")
      const pointer = length !== undefined && variable.name === "ptr"
      if (variable.variablesReference)
        handles.set(variable.variablesReference, slice ? "slice" : pointer ? length : undefined)
      if (slice || pointer) return { ...variable, memoryReference: undefined }
      const ref = variable.memoryReference
      if (ref) {
        const limit = typeof parent === "number" ? parent : guestLimits.maxWasmMemoryBytes
        memory.set(ref, Math.min(limit, memory.get(ref) ?? limit))
      }
      return variable
    })
  }
  async function inspect(frameId = stopped().frames[0]?.id) {
    const stop = stopped()
    if (!stop.frames.some(frame => frame.id === frameId)) throw new Error("Unknown frame")
    const { scopes } = await session.request<{ scopes: DebugScope[] }>("scopes", { frameId })
    checkStop(stop)
    const locals = scopes.find(scope => scope.presentationHint === "locals" || scope.name === "Locals")
    return locals ? variables(locals.variablesReference) : []
  }
  async function children(reference: number) {
    if (!handles.has(reference)) throw new Error("Unknown or expired variable reference")
    return variables(reference)
  }
  async function readMemory(memoryReference: string, offset: number, count: number) {
    const stop = stopped()
    const limit = memory.get(memoryReference)
    if (limit === undefined) throw new Error("Unknown or expired memory reference")
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(count) || count < 1 ||
        count > CODING_LIMITS.memoryBytes || offset + count > limit || !/^0x[0-9a-f]{1,8}$/i.test(memoryReference) ||
        Number(memoryReference) + offset + count > guestLimits.maxWasmMemoryBytes)
      throw new Error("Invalid memory range")
    const result = await session.request<DebugMemory>("readMemory", { memoryReference, offset, count })
    checkStop(stop)
    return memoryData(result, count)
  }

  const timeout = setTimeout(() => live.abort(new Error("Debug launch timed out")), CODING_LIMITS.buildMs)
  try {
    await session.initialize()
    const first = await observe(pending.promise)
    if (first.kind !== "stopped") throw new Error("The process exited before stopping")
    let resolved: ResolvedBreakpoint[]
    if ("name" in breakpoint) {
      const result = await session.request<{ breakpoints: ResolvedBreakpoint[] }>(
        "setFunctionBreakpoints", { breakpoints: [{ name: breakpoint.name }] })
      resolved = result.breakpoints
      if (!resolved[0]?.verified) throw new Error("Unverified function breakpoint")
      await step("continue")
    } else {
      resolved = session.getResolvedBreakpoints(debugPath(breakpoint.path))
      if (!resolved.some(point => point.verified && point.line === breakpoint.line))
        throw new Error("Unverified source breakpoint")
    }
    return {
      get state() {
        lifecycle.throwIfAborted()
        if (!state) throw new Error("The process is running")
        return state
      },
      get closed() { return lifecycle.aborted || state?.kind === "exited" },
      id: session.generation, resolved, inspect, children, readMemory, step, dispose,
    }
  } catch (error) {
    await dispose()
    throw error
  } finally { clearTimeout(timeout) }
}

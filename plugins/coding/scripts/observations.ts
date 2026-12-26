import { connect } from "../src/language"
import type { BrowserInput, createBrowserProvider } from "../src/browser/provider"

type Tools = ReturnType<typeof createBrowserProvider>
const base = new URL("./coding/", location.href)

async function outcome<T>(request: Promise<T>) {
  try { return { result: await request } }
  catch (error) { return { error: String(error) } }
}

/** The application keeps this completion disabled. This separate probe is run
 * deliberately with an isolated profile and one throwaway clangd generation. */
async function vector(input: BrowserInput, tools: Tools) {
  const [source, header] = input.files
  const content = source.content.replace("int main() {", "#include <vector>\nint main() {")
    .replace("Record row = {37};", "std::vector<unsigned> lengths{37};\n  Record row = {lengths.front()};")
  const lines = content.split("\n")
  const line = lines.findIndex(value => value.includes("front()"))
  const position = { line, character: lines[line].indexOf("front()") }
  const project = { ...input, id: "vector", files: [{ ...source, content }, header] }
  const control = new AbortController()
  const measures: Record<string, unknown> = {}
  try {
    const query = await connect(base, project, control)
    const read = (method: "hover" | "definition" | "completion") =>
      outcome(query(content, method, position, AbortSignal.any([control.signal, AbortSignal.timeout(20_000)])))
    measures.hover = await read("hover")
    measures.definition = await read("definition")
    if (!JSON.stringify(measures.hover).includes("unsigned int &") ||
        !JSON.stringify(measures.definition).includes("__vector/vector.h"))
      throw new Error("The vector method or packaged definition was missing")
    const [completion, pending] = await Promise.all([read("completion"), read("hover")])
    measures.completion = completion
    measures.pending = pending
    if (control.signal.aborted) {
      measures.aborted = String(control.signal.reason)
      if (!completion.error || !pending.error) throw new Error("An aborted clangd worker returned stale data")
    }
  } finally { control.abort() }
  const guarded = await outcome(tools.language(project, "completion", position))
  if (!guarded.error) throw new Error("The known failing completion is enabled")
  const recovery = await tools.language(project, "hover", position)
  if (!JSON.stringify(recovery).includes("unsigned int")) throw new Error("Hover did not recover")
  const build = await tools.build(project, false)
  if (!build.success) throw new Error(build.stderr || "Vector compilation failed")
  const result = await tools.run(build)
  if (result.stdout !== "43\n" || result.exitCode) throw new Error("Vector run failed")
  return { ...measures, guarded, recovery, result }
}

async function zig(input: BrowserInput, tools: Tools) {
  const [source, sibling] = input.files
  const entry = "unsaved.zig"
  const content = source.content.replace(".len = 37", ".len = 37, .fresh = 0")
  const dependency = { ...sibling, content: sibling.content.replace("len: u32", "len: u16, fresh: u32") }
  const draft = { ...input, entry, id: "draft", files: [{ path: entry, content }, dependency] }
  const control = new AbortController()
  let completion: unknown
  try {
    // Only the unsaved entry gets didOpen. The worker receives the full mirror.
    const query = await connect(base, draft, control, new Set())
    completion = await query(content, "completion", { line: 7, character: 22 }, AbortSignal.timeout(20_000))
  } finally { control.abort() }
  const results = JSON.stringify(completion)
  if (!results.includes("fresh") || !results.includes("u16")) throw new Error("ZLS missed the unopened dependency")
  const position = { line: 7, character: 22 }
  const stale = outcome(tools.language(draft, "hover", position))
  const restored = tools.language(input, "hover", position)
  const [superseded, current] = await Promise.all([stale, restored])
  if (!superseded.error || !JSON.stringify(current).includes("u32")) throw new Error("Stale ZLS response")
  const nonzero = { ...input, files: [{ ...source, content: source.content.replace(
    "try out.interface.flush();", "try out.interface.flush();\n    std.process.exit(7);",
  ) }, sibling] }
  const build = await tools.build(nonzero, true)
  if (!build.success) throw new Error(build.stderr)
  const session = await tools.debug(build, { path: source.path, line: 10 })
  try {
    const stop = await session.step("continue")
    const exit = stop.kind === "stopped" ? await session.step("continue") : stop
    if (exit.kind !== "exited" || exit.exitCode !== 7) throw new Error("Incorrect nonzero Zig exit status")
    return { completion, superseded, current, stop, exit }
  } finally { await session.dispose() }
}

async function guest(input: BrowserInput, tools: Tools) {
  const program = (id: string, content: string) =>
    tools.build({ ...input, id, files: [{ path: input.entry, content }] }, false)
  const [loop, trap, growth] = await Promise.all([
    program("loop", "int main(void) { volatile unsigned n = 0; for (;;) ++n; }"),
    program("trap", "int main(void) { __builtin_trap(); }"),
    program("growth", `int main(void) {
  unsigned before = __builtin_wasm_memory_grow(0, 2);
  if (before == (unsigned)-1) return 1;
  volatile unsigned char *boundary = (unsigned char *)((before + 1) * 65536u - 1);
  boundary[0] = 42;
  boundary[1] = 43;
  if (boundary[0] != 42 || boundary[1] != 43) return 2;
  return __builtin_wasm_memory_grow(0, 4096) == (unsigned)-1 ? 0 : 3;
}`),
  ])
  for (const build of [loop, trap, growth]) if (!build.success) throw new Error(build.stderr)
  const controller = new AbortController()
  const stop = async () => {
    const active = outcome(tools.run(loop, controller.signal))
    const timer = setTimeout(() => controller.abort(), 250)
    try { return await active } finally { clearTimeout(timer) }
  }
  // One worker remains occupied by clangd. Start the fourth exercise after
  // the short growth test frees its slot.
  const [cancel, timeout, limits] = await Promise.all([
    stop(), outcome(tools.run(loop)), tools.run(growth).then(async result => {
      const memory = result.memory
      if (!memory) throw new Error("Missing completed guest memory")
      const boundary = memory.byteLength - 65536 - 1
      const bytes = Array.from(new Uint8Array(memory, boundary, 2))
      const fault = await tools.run(trap)
      return { exit: result.exitCode, boundary, bytes, trap: fault.stderr, trapped: !!fault.trap && fault.exitCode === null }
    }),
  ])
  if (!cancel.error?.includes("AbortError") || !timeout.error?.includes("TimeoutError") ||
      limits.exit !== 0 || limits.bytes.join(",") !== "42,43" || !limits.trapped || !limits.trap.includes("unreachable"))
    throw new Error("Guest limits failed " + JSON.stringify({ cancel, timeout, limits }))
  return { cancel, timeout, limits }
}

type Probe = (input: BrowserInput, tools: Tools) => Promise<unknown>
export const observations: Partial<Record<BrowserInput["language"], Probe>> = { cpp: vector, c: guest, zig }

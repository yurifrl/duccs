import {
  type CodingRead, codingReads, codingTool, type PluginRegistrations, type TransientHarnessTurn,
} from "@duck/contracts"

export const fixtureDriver = "coding-fixture"

/** Installed only in the temporary data directory. This driver has no provider,
 * disk access or resume state. Every assertion observes a real harness call. */
export default function register(): PluginRegistrations {
  return { drivers: [{
    id: fixtureDriver,
    async run() {
      return [{ type: "text", text: "Share the second field read to inspect the declaration." }]
    },
    async transient(turn) {
      return {
        run: async () => [{ type: "text", text: await inspectSelection(turn) }],
        close: async () => {},
      }
    },
  }] }
}

async function inspectSelection(turn: TransientHarnessTurn) {
  const call = (action: CodingRead | "review", args: unknown = {}) => {
    turn.signal.throwIfAborted()
    return turn.call({ callId: crypto.randomUUID(), name: codingTool(action), args })
  }
  const read = async (action: CodingRead, args?: unknown) => {
    const answer = await call(action, args)
    if (answer.failed) throw new Error(`${action} refused`)
    return JSON.parse(answer.output) as unknown
  }

  const { text, range } = codingReads.context.result.parse(await read("context"))
  if (text === "typo") {
    const { diagnostics } = codingReads.buildDiagnostics.result.parse(await read("buildDiagnostics"))
    const problem = diagnostics.find(issue => issue.severity === "error" && issue.location)?.location
    if (!problem) throw new Error("Missing build location")
    return "Compiler location " + problem.path + ":" + (problem.start.line + 1) + ":" + (problem.start.character + 1)
  }
  if (text.includes("siteB")) {
    const snapshot = async (metric: string) => {
      const result = codingReads.heap.result.parse(await read("heap", { metric }))
      const sites = result.stacks.map(row => row.frames[0]?.split(" ")[0] + " " + row.value)
      return result.metric + " · " + result.total + " " + result.unit + " · " + sites.join(", ")
    }
    const [peak, last, missing] = await Promise.all([
      snapshot("Live heap #3"), snapshot("Live heap #5"), call("heap", { metric: "Total allocated" }),
    ])
    if (!missing.failed) throw new Error("A snapshot was presented as allocation history")
    return peak + ". " + last + ". Total allocations are unavailable."
  }

  const stack = await call("stack")
  const frames = stack.failed ? [] : codingReads.stack.result.parse(JSON.parse(stack.output)).frames
  const frame = frames[0]
  const cpp = stack.failed || frame?.path === "main.cpp"
  if (text !== "len") throw new Error("Unexpected selection")
  let alternate = false
  if (cpp) {
    const [hover, definition] = await Promise.all([read("hover"), read("definition")])
    const { description } = codingReads.hover.result.parse(hover)
    const { locations } = codingReads.definition.result.parse(definition)
    if (range.from !== 190 || range.to !== 193) return "Select the second occurrence on line 8."
    alternate = !!stack.failed && description.includes("unsigned long")
    const column = alternate ? 30 : 31
    if ((!alternate && !description.includes("unsigned short")) || !locations.some(({ path, start, end }) =>
      path === "record.hpp" && start.line === 0 && start.character === column && end.character === column + 3)) {
      return "The declaration in the edited header did not match."
    }
  }
  if (!stack.failed) {
    if (!frame?.name.includes("measure") || !frame.path ||
      cpp && (frame.line !== 10 || frames[1]?.name !== "main" || frames[1].line !== 15)) throw new Error("Unexpected stack")
    const { variables } = codingReads.variables.result.parse(await read("variables", { frameId: frame.id }))
    const local = variables.find(item => item.name === "local")
    let buffer = variables.find(item => item.name === "bytes")
    if (frame.path.endsWith(".zig")) {
      const children = async (variablesReference?: number) =>
        codingReads.children.result.parse(await read("children", { variablesReference })).variables
      const slice = await children(buffer?.variablesReference)
      buffer = (await children(slice.find(field => field.name === "ptr")?.variablesReference))[0]
    }
    const memoryReference = buffer?.memoryReference
    if (local?.value !== "42" || !memoryReference) throw new Error("Unexpected frame")
    const memory = await call("memory", { memoryReference, offset: 0, count: 4 })
    if (!turn.tools.some(tool => tool.name === codingTool("memory"))) {
      if (!memory.failed) throw new Error("A denied memory read succeeded")
      return "The memory request was denied."
    }
    if (memory.failed) throw new Error("Memory read failed")
    const { bytes } = codingReads.memory.result.parse(JSON.parse(memory.output))
    if (bytes.join(",") !== "68,85,67,67") throw new Error("Unexpected bytes")
    if (!cpp) return frame.path + ":" + frame.line + " · local = " + local.value + " · " + String.fromCharCode(...bytes.map(Number))
  }
  const review = await call("review", { text: "Confirmed the updated field type at this occurrence." })
  if (review.failed) throw new Error("Review refused")
  if (alternate) return "The alternate declaration and its second use agree."
  return stack.failed ? "The edited declaration and its second use agree."
    : "The edited declaration, paused frame and four bytes all match."
}

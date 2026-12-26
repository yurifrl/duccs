import { SaxesParser } from "saxes"
import type { Report, Stack } from "../reports"
import { count, limitFrames, limitStacks, metric, type Parsed } from "./values"

function unsupported(): never { throw new Error("Unsupported Memcheck XML") }

type Fields = Record<string, string>
function set(fields: Fields, name: string, value: string) {
  if (Object.hasOwn(fields, name)) unsupported()
  fields[name] = value
}

function label({ ip, fn, dir, file, line }: Fields) {
  const name = fn || ip || unsupported()
  if (!file) return name
  const path = dir && !file.startsWith("/") ? dir + "/" + file : file
  return name + " (" + path + (line ? ":" + count(line) : "") + ")"
}

/** A Memcheck error may contain secondary stacks (e.g. a previous free). Only the first
 * stack is the site of the reported event. Do not count a secondary stack as another error. */
export function memcheck(text: string): Parsed {
  const errors: Report["errors"] = []
  const leaks = new Map<string, Stack[]>()
  const elements: string[] = []
  const header: Fields = Object.create(null)
  let error: Fields = Object.create(null)
  let frame: Fields = Object.create(null)
  let frames: string[] = []
  let content = ""
  let primary = false
  let stacks = 0
  let stackFrames = 0
  let finished = false
  const xml = new SaxesParser()
  xml.on("doctype", unsupported)
  xml.on("processinginstruction", unsupported)
  xml.on("attribute", unsupported)
  xml.on("cdata", unsupported)
  xml.on("xmldecl", decl => { if (decl.encoding && !/^utf-8$/i.test(decl.encoding)) unsupported() })
  xml.on("opentag", ({ name }) => {
    elements.push(name)
    content = ""
    if (elements[0] !== "valgrindoutput" || elements.length > 12) unsupported()
    const path = elements.slice(1).join("/")
    if (path === "error") {
      error = Object.create(null)
      frames = []
      primary = false
    }
    if (path === "error/stack") {
      limitStacks(++stacks)
      stackFrames = 0
    }
    if (path === "error/stack/frame") {
      limitFrames(++stackFrames)
      frame = Object.create(null)
    }
  })
  xml.on("text", value => { content += value })
  xml.on("closetag", ({ name }) => {
    const path = elements.slice(1).join("/")
    const value = content.trim()
    if (["protocoltool", "protocolversion", "tool"].includes(path)) set(header, name, value)
    if (path === "status/state" && value === "FINISHED") finished = true
    if (["error/kind", "error/what", "error/xwhat/text", "error/xwhat/leakedbytes", "error/xwhat/leakedblocks"].includes(path))
      set(error, name, value)
    if (path.startsWith("error/stack/frame/") && elements.length === 5) set(frame, name, value)
    if (path === "error/stack/frame" && !primary) frames.push(label(frame))
    if (path === "error/stack") primary = true
    if (path === "error") {
      const kind = error.kind || unsupported()
      const message = error.what || error.text || unsupported()
      limitStacks(errors.length + 1)
      errors.push({ kind, message, frames })
      if (kind.startsWith("Leak_")) {
        count(error.leakedblocks)
        if (!leaks.has(kind)) leaks.set(kind, [])
        leaks.get(kind)!.push({ frames, value: count(error.leakedbytes) })
      }
    }
    elements.pop()
    content = ""
  })
  for (let i = 0; i < text.length; i += 65_536) xml.write(text.slice(i, i + 65_536))
  xml.close()
  if (!finished || header.protocoltool !== "memcheck" || header.tool !== "memcheck" || header.protocolversion !== "4")
    unsupported()
  return { errors, metrics: [...leaks].map(([kind, values]) => metric(kind, "bytes", values)) }
}

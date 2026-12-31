import { JSONParser, TokenType } from "@streamparser/json"
import { count, frame, limitFrames, limitStacks, metric, type Parsed } from "./values"

interface Point {
  fs: number[]
  tb: number
  gb: number
  eb: number
  tbk: number
}

/** DHAT records each site's bytes at t-gmax. Its private maximum can be at a different time. */
export function dhat(bytes: Uint8Array): Parsed {
  const parser = new JSONParser({
    keepStack: false, stringBufferSize: 65_536,
    paths: ["$.dhatFileVersion", "$.mode", "$.pps.*", "$.pps.*.fs.*", "$.ftbl.*"],
  })
  let depth = 0
  let version: unknown
  let mode: unknown
  const framesById: string[] = []
  const sites: Point[] = []
  parser.onToken = ({ token }) => {
    if (token === TokenType.LEFT_BRACE || token === TokenType.LEFT_BRACKET) depth++
    if (token === TokenType.RIGHT_BRACE || token === TokenType.RIGHT_BRACKET) depth--
    if (depth > 8) throw new Error("Invalid DHAT nesting")
  }
  parser.onValue = ({ stack, key, value }) => {
    if (stack.length === 1) {
      if (key === "dhatFileVersion") version = value
      else if (key === "mode") mode = value
    } else if (stack.length === 4) limitFrames(count(key) + 1)
    else if (stack[1].key === "ftbl") {
      if (key !== framesById.length || typeof value !== "string") throw new Error("Invalid DHAT frame table")
      framesById.push(frame(value))
    } else {
      limitStacks(sites.length + 1)
      if (key !== sites.length || !value || typeof value !== "object" || !("fs" in value) || !Array.isArray(value.fs))
        throw new Error("Invalid DHAT allocation site")
      limitFrames(value.fs.length)
      sites.push({ fs: value.fs.map(count), tb: count(value.tb), eb: count(value.eb), gb: count(value.gb), tbk: count(value.tbk) })
    }
  }
  for (let i = 0; i < bytes.length; i += 65_536) parser.write(bytes.subarray(i, i + 65_536))
  if (!parser.isEnded) parser.end()
  if (version !== 2 || mode !== "heap" || !framesById.length || !sites.length) throw new Error("Expected a DHAT v2 heap report")
  const points = sites.map(point => ({ frames: point.fs.map(index => {
    if (!framesById[index]) throw new Error("Missing DHAT frame")
    return framesById[index]
  }), point }))
  const read = (name: string, key: "gb" | "eb" | "tb" | "tbk", unit: string) => metric(name, unit,
    points.map(({ frames, point }) => ({ frames, value: count(point[key]) })))
  return { metrics: [
    read("Live at global peak", "gb", "bytes"), read("Retained at exit", "eb", "bytes"),
    read("Total allocated", "tb", "bytes"), read("Allocation count", "tbk", "blocks"),
  ] }
}

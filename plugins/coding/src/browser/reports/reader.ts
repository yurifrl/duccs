import { checkReportSize, reportLimits, type Format, type Report, type ReportInput } from "../reports"
import { dhat } from "./dhat"
import { massif } from "./massif"
import { memcheck } from "./memcheck"
import { pprof } from "./pprof"
import type { Parsed } from "./values"

async function expand(bytes: Uint8Array) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  const body = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream("gzip"))
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of body) {
    length += chunk.length
    if (length > reportLimits.expandedBytes) throw new Error("Expanded report exceeds 128 MiB")
    chunks.push(chunk)
  }
  const inflated = new Uint8Array(length)
  let position = 0
  for (const chunk of chunks) {
    inflated.set(chunk, position)
    position += chunk.length
  }
  return inflated
}

const decodeText = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true }).decode(bytes)
const parsers: Record<Format, (bytes: Uint8Array) => Parsed> = {
  pprof, dhat, massif: bytes => massif(decodeText(bytes)), memcheck: bytes => memcheck(decodeText(bytes)),
}

function identify(bytes: Uint8Array): Format {
  const prefix = new TextDecoder().decode(bytes.subarray(0, 256)).trimStart()
  if (prefix.startsWith("desc:") || prefix.startsWith("time_unit:")) return "massif"
  if (prefix.startsWith("{")) return "dhat"
  if (prefix.startsWith("<")) return "memcheck"
  return "pprof"
}

/** Worker entry. The report identity includes the original imported bytes, including compression. */
export async function decodeReport(input: ReportInput): Promise<Report> {
  checkReportSize(input.bytes)
  const bytes = await expand(input.bytes)
  const format = input.format === "auto" ? identify(bytes) : input.format
  if (!Object.hasOwn(parsers, format)) throw new Error("Unknown report format")
  const parsed = parsers[format](bytes)
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(input.bytes))
  const id = format + "-" + Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("")
  return { id, format, errors: [], ...parsed }
}

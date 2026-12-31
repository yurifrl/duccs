import { Profile, type ValueType } from "pprof-format"
import { count, limitFrames, limitStacks, metric, type Parsed } from "./values"

/** The upstream decoder tolerates a truncated final field. Bound complete protobuf
 * envelopes and count samples before letting it allocate any of the profile tables. */
function validate(bytes: Uint8Array) {
  let offset = 0
  let samples = 0
  function varint() {
    let result = 0
    for (let shift = 0; shift < 64; shift += 7) {
      const byte = bytes[offset++]
      if (byte === undefined || shift === 63 && byte > 1) break
      result += (byte & 127) * 2 ** shift
      if (byte < 128) return result
    }
    throw new Error("Invalid pprof integer")
  }
  while (offset < bytes.length) {
    const tag = varint()
    const field = Math.floor(tag / 8)
    if (field < 1 || field > 15) throw new Error("Unknown pprof field")
    if (tag % 8 === 0) {
      varint()
    } else if (tag % 8 === 2) {
      if (field === 2) limitStacks(++samples)
      const bytesInField = varint()
      if (bytesInField > bytes.length - offset) throw new Error("Truncated pprof field")
      offset += bytesInField
    } else throw new Error("Unsupported pprof wire type")
  }
}

function table<T extends { id: number | bigint }>(rows: T[]) {
  const result = new Map<number, T>()
  for (const row of rows) {
    const id = count(row.id)
    if (!id || result.has(id)) throw new Error("Invalid pprof table")
    result.set(id, row)
  }
  return (index: number | bigint) => {
    const found = result.get(count(index))
    if (!found) throw new Error("Missing pprof location or function")
    return found
  }
}

export function pprof(bytes: Uint8Array): Parsed {
  validate(bytes)
  const profile = Profile.decode(bytes)
  if (!profile.sampleType.length || profile.stringTable.strings[0] !== "") throw new Error("Invalid pprof profile")
  const string = (index: number | bigint) => {
    const value = profile.stringTable.strings[count(index)]
    if (value === undefined) throw new Error("Missing pprof string")
    return value
  }
  const names = (type: ValueType) => ({ name: string(type.type), unit: string(type.unit) })
  const period = profile.periodType ? { ...names(profile.periodType), value: count(profile.period) } : undefined
  if (!profile.sample.length) return { period, metrics: [], empty: true }
  const location = table(profile.location)
  const symbol = table(profile.function)
  const rows = profile.sample.map(sample => {
    if (sample.value.length !== profile.sampleType.length) throw new Error("Missing pprof sample values")
    limitFrames(sample.locationId.length)
    const frames: string[] = []
    for (const index of sample.locationId) {
      const point = location(index)
      if (!point.line.length) frames.push("0x" + point.address.toString(16))
      limitFrames(frames.length + point.line.length)
      for (const line of point.line) {
        const fn = symbol(line.functionId)
        const file = string(fn.filename)
        const name = string(fn.name) || string(fn.systemName) || "[unknown]"
        frames.push(file && line.line ? name + " (" + file + ":" + count(line.line) + ")" : name)
      }
    }
    return { frames, values: sample.value }
  })
  const metrics = profile.sampleType.map((type, index) => {
    const { name, unit } = names(type)
    return metric(name, unit, rows.map(row => ({ frames: row.frames, value: count(row.values[index]) })))
  })
  return { metrics, period }
}

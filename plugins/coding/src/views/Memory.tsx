import { useState } from "react"
import { CODING_LIMITS } from "@duck/contracts"

import { type CodingPanel, Panel, useCoding } from "../components"
import { hex } from "../memory"

export function Memory({ controller }: CodingPanel) {
  const session = useCoding(controller)
  const [count, setCount] = useState(4)
  const [address, setAddress] = useState("0")
  const runs = session.project?.runs
  const page = runs?.memory
  const memory = runs?.completed
  const historical = page && (page.stop ? page.stop !== runs?.paused?.state.id : page.runId !== memory?.runId)
  const offset = /^(0x[0-9a-f]+|\d+)$/i.test(address) ? Number(address) : NaN
  const invalid = !Number.isInteger(count) || count < 1 || count > CODING_LIMITS.memoryBytes
  const readable = (start: number) => !invalid && Number.isSafeInteger(start) && start >= 0 &&
    start + count <= (memory?.buffer.byteLength ?? CODING_LIMITS.guestMemoryBytes)
  const size = (
    <label>Bytes <input type="number" min={1} max={CODING_LIMITS.memoryBytes} value={count}
      onChange={(e) => setCount(Number(e.target.value))} /></label>
  )
  return (
    <Panel session={session}>
      {memory && runs && <div className="coding-row">
        <strong>Completed run</strong>
        <small>{memory.runId.slice(0, 8)} · {memory.buffer.byteLength.toLocaleString()} bytes · {new Date(memory.capturedAt).toLocaleTimeString()}</small>
        <label>Offset <input aria-label="Run memory offset" size={10} value={address}
          onChange={(event) => setAddress(event.target.value)} /></label>
        {size}
        <button disabled={!readable(offset)} onClick={() => runs.readCompleted(offset, count)}>Read</button>
        {!readable(offset) && <small className="issue">Select a range inside the run.</small>}
      </div>}
      {page && runs ? <>
        <div className="coding-row">
          <strong>{historical ? "Historical snapshot" : page.stop ? "Live memory" : "Run snapshot"}</strong>
          <small>{page.stop ? "Stop " + page.stop.slice(0, 8) : "Run " + page.runId?.slice(0, 8)} · {new Date(page.capturedAt).toLocaleTimeString()}</small>
          {!memory && size}
          {(["Previous", "Read", "Next"] as const).map((label, i) => {
            const start = page.offset + (i - 1) * page.bytes.length
            if (memory && i === 1) return null
            return <button key={label} disabled={historical || !readable(start)} onClick={() => {
              if (page.stop) void runs.readMemory(page.reference, start, count)
              else {
                setAddress("0x" + start.toString(16))
                runs.readCompleted(start, count)
              }
            }}>{label}</button>
          })}
        </div>
        <div className="coding-bytes">
          {Array.from({ length: Math.ceil(page.bytes.length / 16) }, (_, row) => {
            const bytes = page.bytes.slice(row * 16, row * 16 + 16)
            return (
              <div key={row}>
                <code>+{(page.offset + row * 16).toString(16).padStart(4, "0")}</code>
                <code className="status">{hex(bytes)}</code>
                <code>{bytes.map((b) => b !== null && b >= 32 && b <= 126 ? String.fromCharCode(b) : "·").join("")}</code>
              </div>
            )
          })}
        </div>
        <small>Little-endian · offsets relative to {page.reference} · ?? marks unreadable bytes</small>
      </> : runs && !memory && <>
        {runs.output?.result.run && <p>No linear memory was captured for this run.</p>}
        <p>Choose Memory beside a stopped local, or run a program that exports linear memory.</p>
        <button onClick={() => session.open("debug")}>Open Debug</button>
      </>}
    </Panel>
  )
}

import { useMemo, useState } from "react"
import { type CodingPanel, Panel, useCoding } from "../components"
import { type HeapEvidence, heapPage, heapPageSize, heapStatus, metricKey } from "../heap"

/** Keep long recordings navigable without putting every snapshot in the tab order. */
const bars = 48

function Report({ heap }: { heap: HeapEvidence }) {
  const { report } = heap
  const [index, select] = useState(0)
  const [offset, page] = useState(0)
  const [errorOffset, errors] = useState(0)
  const item = report.metrics[index]
  const metric = item && !report.empty ? heapPage(heap, metricKey(item), offset) : undefined
  const pick = (value: number) => { select(value); page(0) }
  const points = useMemo(() => report.metrics
    .filter((entry) => entry.snapshot && entry.name === item?.name && entry.unit === item.unit)
    .sort((left, right) => left.snapshot!.index - right.snapshot!.index), [report, item?.name, item?.unit])
  const high = points.reduce((peak, entry) => Math.max(peak, entry.total), 0)
  const last = points.at(-1)
  const point = item?.snapshot
  const start = point ? Math.floor(point.index / bars) * bars : 0
  const shown = points.slice(start, start + bars)
  const choices = point ? report.metrics.filter((entry) => entry.snapshot?.index === point.index) : report.metrics
  const sampling = heap.sampleRate === 1 ? undefined : report.period

  return (
    <>
      {metric && <div className="coding-row coding-metric">
        <select aria-label="Heap metric" value={index} onChange={(e) => pick(Number(e.target.value))}>
          {choices.map((entry, pos) => (
            <option key={metricKey(entry)} value={point ? report.metrics.indexOf(entry) : pos}>
              {metricKey(entry)}{entry.snapshot?.peak && " · recorded peak"}
            </option>
          ))}
        </select>
        <strong>{metric.total.toLocaleString()} {metric.unit}</strong>
        {last && last !== item && <small>Last {last.total.toLocaleString()} {last.unit}</small>}
      </div>}
      {report.empty && <p>No samples recorded. Allocation volume is unknown.</p>}
      {point && <>
        <div className="coding-chart" role="group" aria-label="Recorded heap snapshots">
          {shown.map((entry) => {
            const sample = entry.snapshot!
            const label = "Snapshot " + sample.index + (sample.peak ? " · recorded peak" : "") +
              " · " + sample.time + " " + sample.unit + " · " + entry.total + " " + entry.unit
            return <button key={sample.index} aria-pressed={entry === item} title={label} aria-label={label}
              onClick={() => pick(report.metrics.indexOf(entry))}>
              <span style={{ height: Math.max(3, 100 * entry.total / Math.max(1, high)) + "%" }} />
            </button>
          })}
        </div>
        <div className="coding-row">
          <small>{shown[0]?.snapshot?.time} → {shown.at(-1)?.snapshot?.time} {point.unit}</small>
          {points.length > bars && <input type="range" aria-label="Snapshot" min={0} max={points.length - 1}
            value={point.index} onChange={(e) => pick(report.metrics.indexOf(points[Number(e.target.value)]))} />}
          <small>Snapshot {point.index} · {point.time} {point.unit}</small>
        </div>
      </>}
      {metric && item && <>
        <div className="coding-list coding-sites">
          {metric.stacks.map((stack, i) => (
            <details key={metric.metric + offset + ":" + i}>
              <summary className="coding-row">
                <strong>{stack.value.toLocaleString()} {metric.unit}</strong>
                <code>{stack.frames[0] ?? "Unknown site"}</code>
              </summary>
              <ol>{stack.frames.map((frame, j) => <li key={j}><code>{frame}</code></li>)}</ol>
            </details>
          ))}
        </div>
        {item.stacks.length > heapPageSize && <>
          <button disabled={!offset} onClick={() => page(offset - heapPageSize)}>Previous sites</button>
          <button disabled={offset + heapPageSize >= item.stacks.length} onClick={() => page(offset + heapPageSize)}>More sites</button>
        </>}
      </>}
      {report.errors.slice(errorOffset, errorOffset + heapPageSize).map((err, i) => (
        <p key={i}><strong>{err.kind}</strong> {err.message} <code>{err.frames.join(" › ")}</code></p>
      ))}
      {report.errors.length > heapPageSize && <>
        <button disabled={!errorOffset} onClick={() => errors(errorOffset - heapPageSize)}>Previous errors</button>
        <button disabled={errorOffset + heapPageSize >= report.errors.length} onClick={() => errors(errorOffset + heapPageSize)}>More errors</button>
      </>}
      <details>
        <summary>{heap.provenance}</summary>
        <code>{report.id}</code>
        {heap.runId ? <p>Run {heap.runId} · Build {heap.buildId} · {heap.time === undefined ? "Run time unknown" : new Date(heap.time).toLocaleString()}</p>
          : <p>Imported file · workload, build, run, collector version and time unknown</p>}
        {sampling && <p>Sample period · {sampling.name} · {sampling.value} {sampling.unit}</p>}
        <p>Coverage · {heap.coverage}</p>
      </details>
      <p>Retained bytes alone cannot establish a leak.</p>
    </>
  )
}

export function Heap({ controller }: CodingPanel) {
  const session = useCoding(controller)
  const [rate, setRate] = useState(1)
  const [record, setRecord] = useState(false)
  const runs = session.project?.runs
  const heap = runs?.heap
  return (
    <Panel session={session}>
      {runs && <>
        <div className="coding-row coding-heap">
          <strong role="status" className="status">{runs.task || !heap ? runs.status : heapStatus(heap)}</strong>
          {heap && <code title={heap.workload}>{heap.workload}</code>}
          {runs.task && <button onClick={() => runs.cancel()}>Cancel</button>}
          <label className="coding-import">Import report
            <input type="file" aria-label="Import report" disabled={!!runs.task}
              onChange={(e) => {
                const file = e.currentTarget.files?.item(0)
                if (file) { setRecord(false); void runs.importReport(file) }
                e.currentTarget.value = ""
              }} />
          </label>
          {heap && <button aria-expanded={record} onClick={() => setRecord(!record)}>Record…</button>}
        </div>
        {(!heap || record) && <div className="coding-row">
          <label>Sampling <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
            <option value={1}>Every allocation</option><option value={2048}>Sample rate 2048</option>
          </select></label>
          <button disabled={!!runs.task || !!runs.paused}
            onClick={() => { setRecord(false); session.start("Profile", rate) }}>Profile allocations</button>
        </div>}
        {heap ? <Report key={heap.report.id} heap={heap} />
          : <p>Open a pprof, Massif, DHAT or Memcheck report, or record a fresh browser run.</p>}
      </>}
    </Panel>
  )
}

import type { DebugRoute, DebugRouteStep } from "@duck/contracts"
import { useState, type CSSProperties } from "react"

import { FAMILY, palette } from "../theme"
import { pressable } from "./pressable"

/**
 * The routing view of the debugger (§8): for one message, who it reached and why, drawn as a graph
 * from the person on the left to the ducks that answered on the right. Where a quick check chose,
 * every duck's score is drawn against the bar it had to clear, so "why this duck and not that one"
 * is read off the picture.
 */

const NODE_W = 190
const NODE_H = 54
const COL_GAP = 96
const ROW_GAP = 14

type Tone = { fg: string; bg: string; line: string }

/** How a step's state reads, and the colours it takes. */
function toneOf(state: DebugRouteStep["state"]): Tone & { label: string } {
  if (state === "running") return { label: "answering", fg: palette.accentDark, bg: palette.accentSoft, line: palette.accentLine }
  if (state === "queued") return { label: "waiting", fg: palette.infoFg, bg: palette.infoBg, line: palette.infoLine }
  if (state === "ok" || state === "parked") return { label: state === "ok" ? "done" : "parked", fg: palette.addFg, bg: palette.addBg, line: palette.addFg }
  if (state === "dropped") return { label: "dropped", fg: palette.faint, bg: palette.paper2, line: palette.line2 }
  return { label: state, fg: palette.dangerFg, bg: palette.delBg, line: palette.dangerFg }
}

/** Where each node sits: the person first, then each step one column right of the step that caused it. */
export function layoutOf(route: DebugRoute): { columns: DebugRouteStep[][]; depth: Map<string, number> } {
  const depth = new Map<string, number>()
  const byId = new Map(route.steps.map((step) => [step.id, step]))
  const depthOf = (step: DebugRouteStep, seen = new Set<string>()): number => {
    const known = depth.get(step.id)
    if (known !== undefined) return known
    // A cause that is not in the picture, or that leads back to this step, places it in the first column.
    seen.add(step.id)
    const parent = step.causedBy === undefined ? undefined : byId.get(step.causedBy)
    const at = parent === undefined || seen.has(parent.id) ? 1 : depthOf(parent, seen) + 1
    depth.set(step.id, at)
    return at
  }
  const columns: DebugRouteStep[][] = []
  for (const step of route.steps) {
    const at = depthOf(step)
    ;(columns[at - 1] ??= []).push(step)
  }
  return { columns: columns.map((column) => column ?? []), depth }
}

const label: CSSProperties = {
  fontFamily: FAMILY.mono, fontSize: 9, fontWeight: 600, letterSpacing: 0.8, textTransform: "uppercase", color: palette.faint,
}

function clock(at: number): string {
  const date = new Date(at)
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":")
}

function Graph({ route, selected, onSelect }: { route: DebugRoute; selected?: string; onSelect: (id: string) => void }) {
  const { columns } = layoutOf(route)
  const rows = Math.max(1, ...columns.map((column) => column.length))
  const height = rows * NODE_H + (rows - 1) * ROW_GAP
  const width = (columns.length + 1) * NODE_W + columns.length * COL_GAP
  const yOf = (index: number, count: number) => (height - (count * NODE_H + (count - 1) * ROW_GAP)) / 2 + index * (NODE_H + ROW_GAP)
  const place = new Map<string, { x: number; y: number }>()
  columns.forEach((column, at) =>
    column.forEach((step, index) => place.set(step.id, { x: (at + 1) * (NODE_W + COL_GAP), y: yOf(index, column.length) })))
  const you = { x: 0, y: yOf(0, 1) }

  return (
    <div style={{ overflow: "auto", padding: "18px 20px" }}>
      <div style={{ position: "relative", width, height }}>
        <svg width={width} height={height} style={{ position: "absolute", inset: 0 }} aria-hidden="true">
          {route.steps.map((step) => {
            const to = place.get(step.id)
            const from = step.causedBy === undefined ? you : place.get(step.causedBy) ?? you
            if (!to) return null
            const tone = toneOf(step.state)
            const x1 = from.x + NODE_W, y1 = from.y + NODE_H / 2, x2 = to.x, y2 = to.y + NODE_H / 2
            const mid = (x1 + x2) / 2
            return (
              <path
                key={step.id}
                d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`}
                fill="none"
                stroke={tone.line}
                strokeWidth={selected === step.id ? 2.5 : 1.5}
                strokeDasharray={step.state === "queued" ? "4 4" : undefined}
                opacity={0.9}
              />
            )
          })}
        </svg>

        <div style={{ position: "absolute", left: you.x, top: you.y, width: NODE_W, height: NODE_H, boxSizing: "border-box", padding: "8px 10px", borderRadius: 10, border: `1px solid ${palette.line2}`, backgroundColor: palette.card }}>
          <div style={label}>you · {clock(route.at)}</div>
          <div style={{ fontFamily: FAMILY.sans, fontSize: 12, lineHeight: "15px", color: palette.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {route.text || "a message"}
          </div>
        </div>

        {route.steps.map((step) => {
          const at = place.get(step.id)
          if (!at) return null
          const tone = toneOf(step.state)
          return (
            <div
              key={step.id}
              {...pressable(() => onSelect(step.id), `inspect ${step.duckName}`, selected === step.id)}
              style={{
                position: "absolute", left: at.x, top: at.y, width: NODE_W, height: NODE_H, boxSizing: "border-box",
                padding: "8px 10px", borderRadius: 10, cursor: "pointer",
                border: `${selected === step.id ? 2 : 1}px solid ${tone.line}`, backgroundColor: tone.bg,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontFamily: FAMILY.sans, fontSize: 12.5, fontWeight: 700, color: palette.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flex: 1, minWidth: 0 }}>
                  {step.duckName}
                </span>
                <span style={{ ...label, color: tone.fg, flex: "none" }}>{tone.label}</span>
              </div>
              <div style={{ fontFamily: FAMILY.mono, fontSize: 9.5, lineHeight: "13px", color: palette.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {step.hold ?? step.why}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Every duck's score from one quick check, highest first, against the bar a duck had to clear. A
 * duck is marked as chosen when the message was in fact handed to it, which is read off the route
 * and not worked out again here: a duck over the bar is still passed over when the channel answers.
 */
function Scores({ step, handed, names }: {
  step: DebugRouteStep
  /** The ducks this step's turn handed the message to. */
  handed: ReadonlySet<string>
  names: ReadonlyMap<string, string>
}) {
  const decision = step.decision
  if (!decision) return null
  const rows = Object.entries(decision.scores).sort((a, b) => b[1] - a[1])
  return (
    <div style={{ padding: "0 20px 18px" }}>
      <div style={{ ...label, marginBottom: 8 }}>
        the quick check · a duck answers at {Math.round(decision.certainty * 100)}% or more
      </div>
      <div style={{ position: "relative", display: "grid", gap: 5, maxWidth: 620 }}>
        {rows.map(([id, score]) => {
          const self = id === "channel"
          const picked = self ? handed.size === 0 : handed.has(id)
          return (
            <div key={id} style={{ display: "grid", gridTemplateColumns: "210px minmax(0, 1fr) 44px", alignItems: "center", gap: 10 }}>
              <span style={{ fontFamily: FAMILY.sans, fontSize: 12, fontWeight: picked ? 700 : 500, color: picked ? palette.ink : palette.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {self ? "the channel itself" : names.get(id) ?? id}
                {picked ? (self ? " · answered" : " · asked") : ""}
              </span>
              <div style={{ position: "relative", height: 12, borderRadius: 6, backgroundColor: palette.paper2, border: `1px solid ${palette.line}` }}>
                <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.round(score * 100)}%`, borderRadius: 5, backgroundColor: picked ? palette.addFg : palette.line2 }} />
                <div aria-hidden="true" style={{ position: "absolute", top: -3, bottom: -3, left: `${decision.certainty * 100}%`, width: 2, backgroundColor: palette.accent }} />
              </div>
              <span style={{ fontFamily: FAMILY.mono, fontSize: 10.5, fontWeight: 600, color: picked ? palette.addFg : palette.faint, textAlign: "right" }}>
                {Math.round(score * 100)}%
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** The messages on the left, the chosen one's graph on the right, and the scores behind the step picked in it. */
export function RoutingView({ routes, names }: { routes: readonly DebugRoute[]; names: ReadonlyMap<string, string> }) {
  const [eventId, setEventId] = useState<string | undefined>(undefined)
  const [stepId, setStepId] = useState<string | undefined>(undefined)
  const route = routes.find((item) => item.eventId === eventId) ?? routes[0]
  if (!route) {
    return (
      <div style={{ flex: 1, display: "grid", placeItems: "center", padding: 24, fontFamily: FAMILY.sans, fontSize: 13, color: palette.muted }}>
        No message has been routed yet. Post one in a channel and it appears here.
      </div>
    )
  }
  // The step shown below the graph: the one picked, or the first that ran a check.
  const step = route.steps.find((item) => item.id === stepId) ?? route.steps.find((item) => item.decision) ?? route.steps[0]

  return (
    <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "300px minmax(0, 1fr)", backgroundColor: palette.paper }}>
      <div role="list" aria-label="routed messages" style={{ overflowY: "auto", borderRight: `1px solid ${palette.line}`, backgroundColor: palette.paper2, padding: 8 }}>
        {routes.map((item) => {
          const on = item.eventId === route.eventId
          return (
            <div
              key={item.eventId}
              {...pressable(() => { setEventId(item.eventId); setStepId(undefined) }, `show where "${item.text}" went`, on)}
              style={{ padding: "8px 10px", marginBottom: 4, borderRadius: 9, cursor: "pointer", border: `1px solid ${on ? palette.accentLine : "transparent"}`, backgroundColor: on ? palette.accentSoft : "transparent" }}
            >
              <div style={label}>#{item.roomName} · {clock(item.at)}</div>
              <div style={{ fontFamily: FAMILY.sans, fontSize: 12.5, lineHeight: "16px", color: palette.ink, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {item.text || "a message"}
              </div>
              <div style={{ fontFamily: FAMILY.mono, fontSize: 9.5, color: palette.faint }}>
                {item.steps.map((entry) => entry.duckName).join(" → ")}
              </div>
            </div>
          )
        })}
      </div>

      <div style={{ minWidth: 0, overflowY: "auto" }}>
        <Graph route={route} {...(step ? { selected: step.id } : {})} onSelect={setStepId} />
        {step ? (
          <>
            <div style={{ padding: "0 20px 14px", fontFamily: FAMILY.sans, fontSize: 12.5, lineHeight: "18px", color: palette.slate }}>
              <span style={{ fontWeight: 700, color: palette.ink }}>{step.duckName}</span> was asked because {step.why}.
              {step.hold ? ` It is waiting: ${step.hold}.` : ""}
            </div>
            <Scores
              step={step}
              handed={new Set(route.steps.filter((item) => item.causedBy === step.id).map((item) => item.duckId))}
              names={names}
            />
          </>
        ) : null}
      </div>
    </div>
  )
}

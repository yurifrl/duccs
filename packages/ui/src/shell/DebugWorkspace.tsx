import {
  TURN_STEPS,
  type DebugAgent,
  type DebugPhase,
  type DebugSnapshot,
  type DebugSource,
  type TurnTimingStep,
} from "@duck/contracts"
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react"

import { FAMILY, palette } from "../theme"
import { pressable } from "./pressable"
import { RoutingView } from "./RoutingView"
import { useDropdown } from "./useDropdown"

type ViewProps = Omit<HTMLAttributes<HTMLDivElement>, "style"> & {
  style?: CSSProperties
  children?: ReactNode
}

/** Native layout box: the debug views are CSS grids and fixed overlays, not Tamagui's flex defaults. */
function View({ style, children, ...rest }: ViewProps) {
  return (
    <div {...rest} style={style}>
      {children}
    </div>
  )
}

type TextProps = Omit<HTMLAttributes<HTMLSpanElement>, "style" | "color"> & {
  fontFamily?: keyof typeof FAMILY
  fontSize?: number | string
  lineHeight?: number | string
  fontWeight?: number | string
  letterSpacing?: number | string
  textTransform?: CSSProperties["textTransform"]
  color?: string
  style?: CSSProperties
  children?: ReactNode
}

/** Native text: Tamagui's typography props mapped once to CSS, so the views keep the mocks' metrics. */
function Text({
  fontFamily,
  fontSize,
  lineHeight,
  fontWeight,
  letterSpacing,
  textTransform,
  color,
  style,
  children,
  ...rest
}: TextProps) {
  return (
    <span
      {...rest}
      style={{
        ...(fontFamily === undefined ? {} : { fontFamily: FAMILY[fontFamily] }),
        ...(fontSize === undefined ? {} : { fontSize }),
        ...(lineHeight === undefined ? {} : { lineHeight }),
        ...(fontWeight === undefined ? {} : { fontWeight }),
        ...(letterSpacing === undefined ? {} : { letterSpacing }),
        ...(textTransform === undefined ? {} : { textTransform }),
        ...(color === undefined ? {} : { color }),
        ...style,
      }}
    >
      {children}
    </span>
  )
}

/** The three debug views the bug button opens. */
export type DebugView = "inspector" | "drawer" | "theater" | "routing"

export interface DebugWorkspaceProps {
  view: DebugView
  onView: (view: DebugView) => void
  onClose: () => void
  snapshot?: DebugSnapshot
  error?: string
  live?: boolean
  onRefresh?: () => void
}

const VIEWS: readonly { id: DebugView; label: string }[] = [
  { id: "inspector", label: "Inspector" },
  { id: "drawer", label: "Drawer" },
  { id: "theater", label: "Theater" },
  { id: "routing", label: "Routing" },
]

const PHASES: Record<
  DebugPhase,
  { label: string; fg: string; bg: string; line: string }
> = {
  idle: { label: "idle", fg: palette.faint, bg: palette.paper2, line: palette.line },
  queued: { label: "queued", fg: palette.infoFg, bg: palette.infoBg, line: palette.infoLine },
  model: {
    label: "waiting on model",
    fg: palette.accentDark,
    bg: palette.accentSoft,
    line: palette.accentLine,
  },
  tool: {
    label: "running a tool",
    fg: palette.accentDark,
    bg: palette.accentSoft,
    line: palette.accentLine,
  },
  parked: { label: "parked", fg: palette.infoFg, bg: palette.infoBg, line: palette.infoLine },
  retrying: { label: "retrying", fg: palette.warnFg, bg: palette.warnBg, line: palette.warnLine },
  error: { label: "error", fg: palette.dangerFg, bg: palette.delBg, line: palette.dangerFg },
}

const SOURCE_COLOR: Record<DebugSource, string> = {
  core: palette.muted,
  routed: palette.infoFg,
  engine: palette.accentDark,
  provider: palette.warnFg,
  tool: palette.addFg,
  error: palette.dangerFg,
}

const STEP_LABELS: Record<TurnTimingStep, string> = {
  event: "event",
  routed: "routed",
  submitted: "submitted",
  firstToken: "first token",
  firstCall: "first call",
  partCommitted: "part",
  posted: "posted",
}

const WINDOW_MS = 120_000

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0")
}

function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}m ${pad(seconds)}s`
}

function fmtClock(at: number): string {
  const date = new Date(at)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function fmtClockMs(at: number): string {
  return `${fmtClock(at)}.${pad(new Date(at).getMilliseconds(), 3)}`
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => part.length > 0)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase()
}

function elapsedOf(agent: DebugAgent, now: number): number | undefined {
  if (agent.startedAt === undefined) return undefined
  if (agent.queue === "idle" && agent.phase === "idle") return undefined
  return Math.max(0, now - agent.startedAt)
}

function bannerOf(agent: DebugAgent, now: number): { title: string; line: string } {
  const elapsed = elapsedOf(agent, now) ?? 0
  const activeCalls = agent.live.calls.filter((call) => call.state !== "done")
  const retryIn =
    agent.engine.retryAt === undefined ? undefined : Math.max(0, agent.engine.retryAt - now)
  switch (agent.phase) {
    case "queued":
      return {
        title: "Queued behind a run",
        line: `Waiting for a room slot for ${fmtDuration(elapsed)}.`,
      }
    case "model": {
      const base =
        agent.live.textLength === 0
          ? `No text from the model after ${fmtDuration(elapsed)}.`
          : `${agent.live.textLength} character(s) written · ${fmtDuration(elapsed)}.`
      if (retryIn !== undefined) {
        return {
          title: "Waiting on the model",
          line: `${base} Retrying in ${fmtDuration(retryIn)}${agent.engine.retryError === undefined ? "" : ` · ${agent.engine.retryError}`}.`,
        }
      }
      if (agent.engine.deferredAt !== undefined) {
        const pollIn = Math.max(0, agent.engine.deferredAt - now)
        return {
          title: "Waiting on the model",
          line: `${base} Provider asked for a deferred poll in ${fmtDuration(pollIn)}.`,
        }
      }
      return { title: "Waiting on the model", line: base }
    }
    case "tool": {
      const names = activeCalls.map((call) => `${call.name} (${call.state})`).join(", ")
      return {
        title: "Running a tool",
        line: names === "" ? `${fmtDuration(elapsed)} into the turn.` : `${names} · ${fmtDuration(elapsed)}.`,
      }
    }
    case "parked": {
      const names = agent.waits.map((wait) => wait.name ?? wait.callId).join(", ")
      const deadlines = agent.waits
        .filter((wait) => wait.until !== undefined)
        .map((wait) => `deadline in ${fmtDuration((wait.until ?? now) - now)}`)
        .join(", ")
      return {
        title: "Parked on a tool",
        line: `${names === "" ? "A call is parked" : `Waiting on ${names}`}${deadlines === "" ? "" : ` · ${deadlines}`}.`,
      }
    }
    case "retrying":
      return {
        title: "Retrying the model",
        line: `${retryIn === undefined ? "Backing off" : `Next attempt in ${fmtDuration(retryIn)}`}${agent.engine.retryError === undefined ? "" : ` · ${agent.engine.retryError}`}.`,
      }
    case "error":
      return {
        title: "Last turn failed",
        line:
          agent.live.failure === undefined
            ? "The turn ended with an error."
            : `${agent.live.failure.reason}${agent.live.failure.detail === undefined ? "" : `: ${agent.live.failure.detail}`}`,
      }
    case "idle":
      return { title: "Idle", line: "No turn in flight for this duck." }
  }
}

function pillStyle(tone: { fg: string; bg: string; line: string }): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "2px 7px",
    borderRadius: 999,
    border: `1px solid ${tone.line}`,
    backgroundColor: tone.bg,
    color: tone.fg,
    fontFamily: FAMILY.mono,
    fontSize: 9.5,
    fontWeight: 600,
    letterSpacing: "0.02em",
    whiteSpace: "nowrap",
  }
}

function Avatar({ agent }: { agent: DebugAgent }) {
  return (
    <View
      style={{
        width: 26,
        height: 26,
        borderRadius: 13,
        backgroundColor: palette.accentSoft,
        color: palette.accentDark,
        display: "grid",
        placeItems: "center",
        fontFamily: FAMILY.mono,
        fontSize: 9.5,
        fontWeight: 700,
        flex: "none",
      }}
    >
      {initialsOf(agent.duckName)}
    </View>
  )
}

function Button({
  children,
  onClick,
  active,
  primary,
  label,
}: {
  children: ReactNode
  onClick: () => void
  active?: boolean
  primary?: boolean
  label?: string
}) {
  const tone = primary === true
    ? { backgroundColor: palette.accent, color: palette.railOnFg, border: palette.accent }
    : {
        backgroundColor: active === true ? palette.accentSoft : palette.paper,
        color: active === true ? palette.accentDark : palette.muted,
        border: active === true ? palette.accentLine : palette.line,
      }
  return (
    <View
      {...pressable(onClick, label ?? "", active)}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        padding: "5px 10px",
        borderRadius: 7,
        border: `1px solid ${tone.border}`,
        backgroundColor: tone.backgroundColor,
        color: tone.color,
        fontFamily: FAMILY.mono,
        fontSize: 10.5,
        fontWeight: 600,
        cursor: "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </View>
  )
}

function ConfigMenu({
  view,
  onView,
}: {
  view: DebugView
  onView: (view: DebugView) => void
}) {
  const { open, setOpen, root } = useDropdown<HTMLDivElement>()
  return (
    <div ref={root} style={{ position: "relative", marginLeft: "auto", flex: "none" }}>
      <View
        {...pressable(() => setOpen((current) => !current), "debug config menu", open)}
        aria-haspopup="menu"
        aria-expanded={open}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "5px 9px",
          borderRadius: 7,
          border: `1px solid ${open ? palette.accentLine : palette.line}`,
          backgroundColor: open ? palette.accentSoft : palette.paper,
          color: open ? palette.accentDark : palette.muted,
          fontFamily: FAMILY.mono,
          fontSize: 10.5,
          fontWeight: 600,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
        Config
        <span aria-hidden="true" style={{ fontSize: 8, opacity: 0.7 }}>▾</span>
      </View>

      {open ? (
        <View
          role="menu"
          aria-label="Debug view"
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            zIndex: 30,
            minWidth: 190,
            padding: 4,
            borderRadius: 10,
            border: `1px solid ${palette.line2}`,
            backgroundColor: palette.card,
            boxShadow: `0 12px 28px -14px ${palette.dockShadow}`,
          }}
        >
          {VIEWS.map((item) => {
            const active = view === item.id
            return (
              <View
                key={item.id}
                {...pressable(() => {
                  setOpen(false)
                  onView(item.id)
                }, `show ${item.label} view`)}
                role="menuitemradio"
                aria-checked={active}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "7px 9px",
                  borderRadius: 6,
                  backgroundColor: active ? palette.accentSoft : "transparent",
                  color: active ? palette.accentDark : palette.ink,
                  fontFamily: FAMILY.sans,
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  cursor: "pointer",
                }}
              >
                <span>{item.label}</span>
                {active ? (
                  <span aria-hidden="true" style={{ fontFamily: FAMILY.mono, fontSize: 10 }}>✓</span>
                ) : null}
              </View>
            )
          })}
        </View>
      ) : null}
    </div>
  )
}

function Header({
  view,
  onView,
  onClose,
  live,
  onRefresh,
  compact,
}: {
  view: DebugView
  onView: (view: DebugView) => void
  onClose: () => void
  live: boolean
  onRefresh?: () => void
  compact?: boolean
}) {
  return (
    <View
      style={{
        flex: "none",
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: compact === true ? "10px 14px" : "12px 16px",
        borderBottom: `1px solid ${palette.line}`,
        backgroundColor: palette.paper,
      }}
    >
      <View style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <Text
          fontFamily="mono"
          fontSize={9.5}
          lineHeight="12px"
          fontWeight="600"
          letterSpacing={1.2}
          textTransform="uppercase"
          color={palette.accent}
        >
          debug · {view}
        </Text>
        <Text
          fontFamily="sans"
          fontSize={16}
          lineHeight="20px"
          fontWeight="700"
          color={palette.ink}
          style={{ whiteSpace: "nowrap" }}
        >
          Agent runtime
        </Text>
      </View>

      <ConfigMenu view={view} onView={onView} />

      <View style={pillStyle(live === true ? PHASES.tool : PHASES.retrying)}>
        <View
          style={{
            width: 5,
            height: 5,
            borderRadius: 3,
            backgroundColor: "currentColor",
          }}
        />
        {live === true ? "live" : "offline"}
      </View>

      {onRefresh === undefined ? null : (
        <Button onClick={onRefresh} label="refresh debug snapshot" primary>
          Refresh
        </Button>
      )}
      <Button onClick={onClose} label="close debug views">
        Close
      </Button>
    </View>
  )
}

function SummaryStrip({ snapshot }: { snapshot?: DebugSnapshot }) {
  if (snapshot === undefined) return null
  const agents = snapshot.agents
  const running = agents.filter((agent) => agent.queue === "running").length
  const queued = agents.filter((agent) => agent.queue === "queued").length
  const stuck = agents.filter((agent) => agent.phase === "model" || agent.phase === "retrying").length
  const parked = agents.filter((agent) => agent.phase === "parked").length
  const items: { text: string; tone: { fg: string; bg: string; line: string } }[] = [
    { text: `${agents.length} agents`, tone: PHASES.idle },
    { text: `${running} running`, tone: PHASES.tool },
    { text: `${queued} queued`, tone: PHASES.queued },
    { text: `${stuck} on model`, tone: PHASES.model },
    { text: `${parked} parked`, tone: PHASES.parked },
    { text: `room limit ${snapshot.roomLimit}`, tone: PHASES.idle },
  ]
  return (
    <View
      style={{
        flex: "none",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        padding: "8px 14px",
        borderBottom: `1px solid ${palette.line}`,
        backgroundColor: palette.paper2,
      }}
    >
      {items.map((item) => (
        <View key={item.text} style={pillStyle(item.tone)}>
          {item.text}
        </View>
      ))}
      <View style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 5 }}>
        <Text fontFamily="mono" fontSize={9.5} color={palette.faint}>
          updated {fmtClock(snapshot.generatedAt)}
        </Text>
      </View>
    </View>
  )
}

function AgentRow({
  agent,
  now,
  selected,
  onSelect,
}: {
  agent: DebugAgent
  now: number
  selected: boolean
  onSelect: () => void
}) {
  const tone = PHASES[agent.phase]
  const elapsed = elapsedOf(agent, now)
  return (
    <View
      {...pressable(onSelect, `inspect ${agent.duckName}`, selected)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "8px 10px",
        marginBottom: 4,
        borderRadius: 9,
        border: `1px solid ${selected ? palette.accentLine : "transparent"}`,
        backgroundColor: selected ? palette.accentSoft : "transparent",
        cursor: "pointer",
      }}
    >
      <Avatar agent={agent} />
      <View style={{ minWidth: 0, flex: 1 }}>
        <Text
          fontFamily="sans"
          fontSize={12.5}
          lineHeight="16px"
          fontWeight="600"
          color={palette.ink}
          style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
        >
          {agent.duckName}
        </Text>
        <Text
          fontFamily="mono"
          fontSize={9.5}
          lineHeight="12px"
          color={palette.faint}
          style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
        >
          #{agent.roomName} · {agent.phase}
        </Text>
      </View>
      <View style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
        <View style={pillStyle(tone)}>{tone.label}</View>
        <Text fontFamily="mono" fontSize={9} color={palette.faint}>
          {elapsed === undefined ? "—" : fmtDuration(elapsed)}
        </Text>
      </View>
    </View>
  )
}

function Roster({
  agents,
  now,
  selectedId,
  onSelect,
}: {
  agents: readonly DebugAgent[]
  now: number
  selectedId?: string
  onSelect: (conversationId: string) => void
}) {
  if (agents.length === 0) {
    return (
      <Text fontFamily="mono" fontSize={10.5} color={palette.faint} style={{ padding: 12 }}>
        No agents.
      </Text>
    )
  }
  return (
    <View style={{ padding: 8 }}>
      {agents.map((agent) => (
        <AgentRow
          key={agent.conversationId}
          agent={agent}
          now={now}
          selected={agent.conversationId === selectedId}
          onSelect={() => onSelect(agent.conversationId)}
        />
      ))}
    </View>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ minWidth: 0 }}>
      <Text
        fontFamily="mono"
        fontSize={9}
        lineHeight="11px"
        fontWeight="600"
        letterSpacing={0.8}
        textTransform="uppercase"
        color={palette.faint}
        style={{ display: "block" }}
      >
        {label}
      </Text>
      <Text
        fontFamily="mono"
        fontSize={10.5}
        lineHeight="14px"
        color={palette.slate}
        style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
      >
        {value}
      </Text>
    </View>
  )
}

function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <View
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        marginBottom: 6,
      }}
    >
      <Text
        fontFamily="mono"
        fontSize={9.5}
        lineHeight="12px"
        fontWeight="600"
        letterSpacing={1}
        textTransform="uppercase"
        color={palette.faint}
      >
        {children}
      </Text>
      {aside}
    </View>
  )
}

function StepStrip({ agent }: { agent: DebugAgent }) {
  const start = agent.timings.event
  return (
    <View
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
        gap: 4,
        padding: 8,
        borderRadius: 9,
        border: `1px solid ${palette.line}`,
        backgroundColor: palette.paper2,
      }}
    >
      {TURN_STEPS.map((step) => {
        const at = agent.timings[step]
        const delta = at === undefined ? undefined : start === undefined ? 0 : at - start
        return (
          <View key={step} style={{ minWidth: 0 }}>
            <Text
              fontFamily="mono"
              fontSize={8.5}
              lineHeight="11px"
              color={at === undefined ? palette.faint : palette.muted}
              style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {STEP_LABELS[step]}
            </Text>
            <Text
              fontFamily="mono"
              fontSize={10}
              lineHeight="13px"
              fontWeight="600"
              color={at === undefined ? palette.line2 : palette.ink}
              style={{ display: "block" }}
            >
              {delta === undefined ? "—" : delta === 0 ? "0" : `+${fmtDuration(delta)}`}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

function CallList({ agent }: { agent: DebugAgent }) {
  if (agent.live.calls.length === 0) {
    return (
      <Text fontFamily="sans" fontSize={11.5} color={palette.faint}>
        {agent.queue === "idle" ? "No turn in flight." : "No tool calls in the current round."}
      </Text>
    )
  }
  return (
    <View style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {agent.live.calls.map((call) => {
        const tone =
          call.state === "done"
            ? PHASES.idle
            : call.state === "sleeping" || call.state === "waiting"
              ? PHASES.parked
              : PHASES.tool
        return (
          <View
            key={call.callId}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "5px 8px",
              borderRadius: 7,
              border: `1px solid ${palette.line}`,
              backgroundColor: palette.paper2,
            }}
          >
            <Text fontFamily="mono" fontSize={11} fontWeight="600" color={palette.ink}>
              {call.name}
            </Text>
            <View style={pillStyle(tone)}>{call.state}</View>
            <Text
              fontFamily="mono"
              fontSize={9.5}
              color={palette.faint}
              style={{ marginLeft: "auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {call.output === undefined ? call.callId : call.output}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

function WaitList({ agent, now }: { agent: DebugAgent; now: number }) {
  if (agent.waits.length === 0) {
    return (
      <Text fontFamily="sans" fontSize={11.5} color={palette.faint}>
        No parked calls.
      </Text>
    )
  }
  return (
    <View style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {agent.waits.map((wait) => (
        <View
          key={wait.callId}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "5px 8px",
            borderRadius: 7,
            border: `1px solid ${palette.infoLine}`,
            backgroundColor: palette.infoBg,
          }}
        >
          <Text fontFamily="mono" fontSize={11} fontWeight="600" color={palette.infoFg}>
            {wait.name ?? "parked call"}
          </Text>
          <Text fontFamily="mono" fontSize={9.5} color={palette.muted}>
            {wait.until === undefined ? wait.callId : `deadline in ${fmtDuration(wait.until - now)}`}
          </Text>
        </View>
      ))}
    </View>
  )
}

function TraceList({ agent }: { agent: DebugAgent }) {
  if (agent.trace.length === 0) {
    return (
      <Text fontFamily="sans" fontSize={11.5} color={palette.faint}>
        No trace yet. Lines appear as this conversation's turns run.
      </Text>
    )
  }
  const shown = agent.trace.slice(-40)
  return (
    <View style={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {shown.map((entry, index) => {
        const last = index === shown.length - 1
        return (
          <View
            key={`${entry.at}-${index}`}
            style={{
              display: "grid",
              gridTemplateColumns: "66px 54px minmax(0, 1fr)",
              alignItems: "start",
              gap: 6,
              padding: "3px 6px",
              borderRadius: 5,
              backgroundColor:
                last && (entry.source === "error" || agent.phase === "error")
                  ? palette.delBg
                  : last
                    ? palette.accentSoft
                    : "transparent",
            }}
          >
            <Text fontFamily="mono" fontSize={9.5} color={palette.faint}>
              {fmtClockMs(entry.at)}
            </Text>
            <Text
              fontFamily="mono"
              fontSize={9}
              fontWeight="600"
              color={SOURCE_COLOR[entry.source]}
              style={{ textTransform: "uppercase" }}
            >
              {entry.source}
            </Text>
            <Text fontFamily="sans" fontSize={11.5} lineHeight="15px" color={palette.slate}>
              {entry.text}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

function AgentDetail({
  agent,
  now,
  rawOpen,
  onToggleRaw,
}: {
  agent: DebugAgent
  now: number
  rawOpen: boolean
  onToggleRaw: () => void
}) {
  const banner = bannerOf(agent, now)
  const tone = PHASES[agent.phase]
  const events = agent.engine
  const engineBits: string[] = []
  if (events.generationAttempt !== undefined) engineBits.push(`attempt ${events.generationAttempt}`)
  if (events.turns !== undefined) engineBits.push(`${events.turns} round(s)`)
  if (events.retryAt !== undefined) engineBits.push(`retry in ${fmtDuration(events.retryAt - now)}`)
  if (events.deferredAt !== undefined) engineBits.push(`deferred in ${fmtDuration(events.deferredAt - now)}`)
  if (events.nestedCalls > 0) engineBits.push(`${events.nestedCalls} nested call(s)`)
  if (events.compactions > 0) engineBits.push(`${events.compactions} compaction(s)`)
  if (events.compactionFailure !== undefined) engineBits.push(`compaction failed: ${events.compactionFailure}`)

  return (
    <View style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12 }}>
      <View style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Avatar agent={agent} />
        <View style={{ minWidth: 0, flex: 1 }}>
          <Text
            fontFamily="sans"
            fontSize={15}
            lineHeight="19px"
            fontWeight="700"
            color={palette.ink}
            style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          >
            {agent.duckName}
          </Text>
          <Text fontFamily="mono" fontSize={10} lineHeight="13px" color={palette.faint}>
            #{agent.roomName} · {agent.phase}
          </Text>
        </View>
        <View style={pillStyle(tone)}>{tone.label}</View>
      </View>

      <View
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 3,
          padding: "9px 11px",
          borderRadius: 10,
          border: `1px solid ${tone.line}`,
          backgroundColor: tone.bg,
        }}
      >
        <Text fontFamily="sans" fontSize={13} lineHeight="17px" fontWeight="700" color={tone.fg}>
          {banner.title}
        </Text>
        <Text fontFamily="sans" fontSize={12} lineHeight="17px" color={palette.slate}>
          {banner.line}
        </Text>
        {engineBits.length > 0 ? (
          <Text fontFamily="mono" fontSize={9.5} lineHeight="13px" color={palette.muted}>
            engine: {engineBits.join(" · ")}
          </Text>
        ) : null}
      </View>

      <View
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "8px 14px",
        }}
      >
        <Fact label="model" value={agent.model ?? "unresolved"} />
        <Fact label="queue" value={agent.queue} />
        <Fact
          label="turn timeout"
          value={`${fmtDuration(agent.timeoutMs)}${agent.startedAt === undefined ? "" : ` · started ${fmtClock(agent.startedAt)}`}`}
        />
        <Fact
          label="live output"
          value={`${agent.live.textLength} char(s) · ${agent.live.running ? "running" : "not running"}`}
        />
      </View>

      <View>
        <SectionTitle>turn timings</SectionTitle>
        <StepStrip agent={agent} />
      </View>

      <View>
        <SectionTitle>tool calls</SectionTitle>
        <CallList agent={agent} />
      </View>

      <View>
        <SectionTitle>parked calls</SectionTitle>
        <WaitList agent={agent} now={now} />
      </View>

      <View>
        <SectionTitle
          aside={
            <Button
              active={rawOpen}
              label={rawOpen ? "hide raw json" : "show raw json"}
              onClick={onToggleRaw}
            >
              Raw JSON
            </Button>
          }
        >
          trace
        </SectionTitle>
        <TraceList agent={agent} />
      </View>

      {rawOpen ? (
        <View>
          <SectionTitle>raw agent state</SectionTitle>
          <pre
            style={{
              margin: 0,
              padding: 10,
              borderRadius: 9,
              border: `1px solid ${palette.line}`,
              backgroundColor: palette.paper2,
              color: palette.slate,
              fontFamily: FAMILY.mono,
              fontSize: 10,
              lineHeight: 1.45,
              overflowX: "auto",
              maxHeight: 280,
              overflowY: "auto",
            }}
          >
            {JSON.stringify(agent, null, 2)}
          </pre>
        </View>
      ) : null}
    </View>
  )
}

function EmptyState({ snapshot, error, live }: { snapshot?: DebugSnapshot; error?: string; live?: boolean }) {
  const message =
    error !== undefined
      ? error
      : snapshot === undefined
        ? "Reading the core's runtime snapshot…"
        : snapshot.agents.length === 0
          ? "No agents in any room yet."
          : undefined
  if (message === undefined) return null
  return (
    <View
      style={{
        flex: 1,
        minHeight: 0,
        display: "grid",
        placeItems: "center",
        padding: 24,
        backgroundColor: palette.paper,
      }}
    >
      <View style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, maxWidth: 360 }}>
        <Text fontFamily="sans" fontSize={13} lineHeight="18px" fontWeight="600" color={palette.muted}>
          {message}
        </Text>
        <Text fontFamily="mono" fontSize={10} color={palette.faint}>
          {live === true ? "live snapshot · refreshes every second" : "the core is not connected"}
        </Text>
      </View>
    </View>
  )
}

function Timeline({
  agents,
  now,
  selectedId,
  onSelect,
}: {
  agents: readonly DebugAgent[]
  now: number
  selectedId?: string
  onSelect: (conversationId: string) => void
}) {
  const windowStart = now - WINDOW_MS
  const ticks = [
    { label: "-2m", left: 0 },
    { label: "-1m 30s", left: 25 },
    { label: "-1m", left: 50 },
    { label: "-30s", left: 75 },
    { label: "now", left: 100 },
  ]
  return (
    <View
      style={{
        flex: "none",
        display: "flex",
        flexDirection: "column",
        backgroundColor: palette.paper,
        borderBottom: `1px solid ${palette.line2}`,
        maxHeight: 260,
        overflow: "hidden",
      }}
    >
      <View
        style={{
          display: "grid",
          gridTemplateColumns: "224px minmax(0, 1fr)",
          alignItems: "center",
          height: 24,
          padding: "0 14px",
          borderBottom: `1px solid ${palette.line}`,
          backgroundColor: palette.paper2,
        }}
      >
        <Text
          fontFamily="mono"
          fontSize={9.5}
          fontWeight="600"
          letterSpacing={0.9}
          textTransform="uppercase"
          color={palette.faint}
        >
          timeline · last 2 minutes
        </Text>
        <View style={{ position: "relative", height: "100%", margin: "0 8px" }}>
          {ticks.map((tick) => (
            <Text
              key={tick.label}
              fontFamily="mono"
              fontSize={9}
              color={tick.label === "now" ? palette.accentDark : palette.faint}
              style={{
                position: "absolute",
                left: `${tick.left}%`,
                top: 7,
                transform: tick.left === 100 ? "translateX(-100%)" : tick.left === 0 ? "none" : "translateX(-50%)",
                whiteSpace: "nowrap",
              }}
            >
              {tick.label}
            </Text>
          ))}
        </View>
      </View>

      <View style={{ overflowY: "auto", padding: "6px 14px 8px" }}>
        {agents.length === 0 ? (
          <Text fontFamily="sans" fontSize={11.5} color={palette.faint} style={{ padding: "10px 0" }}>
            Nothing running.
          </Text>
        ) : (
          agents.map((agent) => {
            const tone = PHASES[agent.phase]
            const active = agent.startedAt !== undefined && agent.queue !== "idle"
            const start = Math.max(agent.startedAt ?? now, windowStart)
            const left = ((start - windowStart) / WINDOW_MS) * 100
            const width = active ? Math.max(0.5, ((now - start) / WINDOW_MS) * 100) : 0
            const selected = agent.conversationId === selectedId
            const elapsed = elapsedOf(agent, now)
            return (
              <View
                key={agent.conversationId}
                style={{
                  display: "grid",
                  gridTemplateColumns: "224px minmax(0, 1fr)",
                  alignItems: "center",
                  height: 46,
                }}
              >
                <View
                  {...pressable(() => onSelect(agent.conversationId), `focus ${agent.duckName} in timeline`, selected)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 7,
                    height: 36,
                    padding: "0 8px",
                    marginRight: 10,
                    borderRadius: 8,
                    border: `1px solid ${selected ? palette.accentLine : "transparent"}`,
                    backgroundColor: selected ? palette.accentSoft : "transparent",
                    cursor: "pointer",
                  }}
                >
                  <Avatar agent={agent} />
                  <View style={{ minWidth: 0, flex: 1 }}>
                    <Text
                      fontFamily="sans"
                      fontSize={12}
                      lineHeight="15px"
                      fontWeight="600"
                      color={palette.ink}
                      style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                    >
                      {agent.duckName}
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize={9}
                      lineHeight="12px"
                      color={tone.fg}
                      style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                    >
                      {tone.label}
                      {elapsed === undefined ? "" : ` · ${fmtDuration(elapsed)}`}
                    </Text>
                  </View>
                </View>
                <View style={{ position: "relative", height: "100%", margin: "0 8px" }}>
                  {ticks.map((tick) => (
                    <View
                      key={tick.label}
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        left: `${tick.left}%`,
                        width: 1,
                        backgroundColor: tick.label === "now" ? palette.accentLineSoft : palette.line,
                      }}
                    />
                  ))}
                  {active ? (
                    <View
                      style={{
                        position: "absolute",
                        top: 15,
                        height: 14,
                        left: `${left}%`,
                        width: `${Math.min(width, 100 - left)}%`,
                        borderRadius: 5,
                        backgroundColor: tone.bg,
                        border: `1px solid ${tone.line}`,
                        overflow: "hidden",
                      }}
                    >
                      {TURN_STEPS.map((step) => {
                        const at = agent.timings[step]
                        if (at === undefined || at < windowStart) return null
                        const tickLeft = ((at - windowStart) / WINDOW_MS) * 100
                        return (
                          <View
                            key={step}
                            aria-label={STEP_LABELS[step]}
                            style={{
                              position: "absolute",
                              top: 0,
                              bottom: 0,
                              left: `${tickLeft}%`,
                              width: 1.5,
                              backgroundColor: tone.fg,
                              opacity: 0.7,
                            }}
                          />
                        )
                      })}
                    </View>
                  ) : null}
                </View>
              </View>
            )
          })
        )}
      </View>
    </View>
  )
}

function Stream({
  agents,
  selectedId,
  onSelect,
}: {
  agents: readonly DebugAgent[]
  selectedId?: string
  onSelect: (conversationId: string) => void
}) {
  const entries = useMemo(() => {
    const merged: { at: number; source: DebugSource; text: string; agent: DebugAgent }[] = []
    for (const agent of agents) {
      for (const entry of agent.trace) {
        merged.push({ ...entry, agent })
      }
    }
    merged.sort((a, b) => a.at - b.at)
    return merged.slice(-30)
  }, [agents])

  return (
    <View style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      <View
        style={{
          flex: "none",
          padding: "10px 14px 8px",
          borderBottom: `1px solid ${palette.line}`,
        }}
      >
        <Text
          fontFamily="mono"
          fontSize={9.5}
          fontWeight="600"
          letterSpacing={0.9}
          textTransform="uppercase"
          color={palette.faint}
        >
          event stream · all agents
        </Text>
      </View>
      <View style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "8px 10px" }}>
        {entries.length === 0 ? (
          <Text fontFamily="sans" fontSize={11.5} color={palette.faint}>
            No trace yet. Events appear as turns run.
          </Text>
        ) : (
          entries.map((entry, index) => {
            const last = index === entries.length - 1
            return (
              <View
                key={`${entry.agent.conversationId}-${entry.at}-${index}`}
                {...pressable(() => onSelect(entry.agent.conversationId), `focus ${entry.agent.duckName}`)}
                style={{
                  display: "grid",
                  gridTemplateColumns: "60px 10px minmax(0, 1fr)",
                  alignItems: "start",
                  gap: 6,
                  padding: "3px 5px",
                  borderRadius: 5,
                  borderBottom: `1px dashed ${palette.line}`,
                  backgroundColor:
                    last && (entry.source === "error" || entry.agent.phase === "error")
                      ? palette.delBg
                      : last
                        ? palette.accentSoft
                        : "transparent",
                  cursor: "pointer",
                }}
              >
                <Text fontFamily="mono" fontSize={9} color={palette.faint}>
                  {fmtClock(entry.at)}
                </Text>
                <View
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    marginTop: 5,
                    backgroundColor: SOURCE_COLOR[entry.source],
                  }}
                />
                <View style={{ minWidth: 0 }}>
                  <Text
                    fontFamily="mono"
                    fontSize={9}
                    fontWeight="600"
                    color={entry.agent.conversationId === selectedId ? palette.accentDark : palette.muted}
                  >
                    {entry.agent.duckName} · {entry.source}
                  </Text>
                  <Text fontFamily="sans" fontSize={11.5} lineHeight="15px" color={palette.slate}>
                    {entry.text}
                  </Text>
                </View>
              </View>
            )
          })
        )}
      </View>
    </View>
  )
}

/**
 * The three debug views (§8, §11): Inspector (a right slide-over), Drawer (a
 * bottom sheet) and Theater (a full-screen timeline). One component owns the
 * view switch and the selected agent so all three read the same runtime
 * snapshot; closing and reopening picks up where the person left off.
 */
export function DebugWorkspace({
  view,
  onView,
  onClose,
  snapshot,
  error,
  live = false,
  onRefresh,
}: DebugWorkspaceProps) {
  const [now, setNow] = useState(() => Date.now())
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [rawOpen, setRawOpen] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const agents = snapshot?.agents ?? []
  const selected =
    agents.find((agent) => agent.conversationId === selectedId) ?? agents[0]

  const empty =
    error !== undefined || snapshot === undefined || snapshot.agents.length === 0

  const body =
    view === "routing" && snapshot !== undefined && error === undefined ? (
      <RoutingView
        routes={snapshot.routes}
        names={new Map(snapshot.agents.map((agent) => [agent.duckId, agent.duckName]))}
      />
    ) : empty ? (
      <EmptyState snapshot={snapshot} error={error} live={live} />
    ) : view === "theater" ? (
      <>
        <Timeline
          agents={agents}
          now={now}
          selectedId={selected?.conversationId}
          onSelect={setSelectedId}
        />
        <View
          style={{
            flex: 1,
            minHeight: 0,
            display: "grid",
            gridTemplateColumns: "290px minmax(0, 1fr) 360px",
            backgroundColor: palette.paper,
          }}
        >
          <View style={{ overflowY: "auto", backgroundColor: palette.paper2, borderRight: `1px solid ${palette.line}` }}>
            <Roster
              agents={agents}
              now={now}
              selectedId={selected?.conversationId}
              onSelect={setSelectedId}
            />
          </View>
          <View style={{ overflowY: "auto", minWidth: 0 }}>
            {selected === undefined ? null : (
              <AgentDetail
                agent={selected}
                now={now}
                rawOpen={rawOpen}
                onToggleRaw={() => setRawOpen((shown) => !shown)}
              />
            )}
          </View>
          <View style={{ minHeight: 0, borderLeft: `1px solid ${palette.line}` }}>
            <Stream agents={agents} selectedId={selected?.conversationId} onSelect={setSelectedId} />
          </View>
        </View>
      </>
    ) : (
      <View style={{ flex: 1, minHeight: 0, display: "flex" }}>
        <View
          style={{
            flex: "none",
            width: view === "inspector" ? 232 : 290,
            overflowY: "auto",
            backgroundColor: palette.paper2,
            borderRight: `1px solid ${palette.line}`,
          }}
        >
          <Roster
            agents={agents}
            now={now}
            selectedId={selected?.conversationId}
            onSelect={setSelectedId}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, overflowY: "auto" }}>
          {selected === undefined ? null : (
            <AgentDetail
              agent={selected}
              now={now}
              rawOpen={rawOpen}
              onToggleRaw={() => setRawOpen((shown) => !shown)}
            />
          )}
        </View>
      </View>
    )

  const header = (
    <Header
      view={view}
      onView={onView}
      onClose={onClose}
      live={live}
      {...(onRefresh === undefined ? {} : { onRefresh })}
    />
  )

  if (view === "theater" || view === "routing") {
    return (
      <View
        role="dialog"
        aria-label={view === "routing" ? "Debug routing" : "Debug theater"}
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          zIndex: 60,
          display: "flex",
          flexDirection: "column",
          backgroundColor: palette.paper2,
        }}
      >
        {header}
        <SummaryStrip snapshot={snapshot} />
        {body}
      </View>
    )
  }

  if (view === "drawer") {
    return (
      <>
        <View
          aria-hidden
          onClick={onClose}
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: 58,
            backgroundColor: "rgba(6,6,7,0.28)",
          }}
        />
        <View
          role="dialog"
          aria-label="Debug drawer"
          style={{
            position: "fixed",
            left: 12,
            right: 12,
            bottom: 12,
            height: "58vh",
            minHeight: 360,
            maxHeight: "82vh",
            zIndex: 60,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            borderRadius: 12,
            border: `1px solid ${palette.line2}`,
            backgroundColor: palette.paper,
            boxShadow: `0 -12px 36px ${palette.dockShadow}`,
          }}
        >
          {header}
          <SummaryStrip snapshot={snapshot} />
          {body}
        </View>
      </>
    )
  }

  return (
    <View
      role="dialog"
      aria-label="Debug inspector"
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        width: 640,
        maxWidth: "100vw",
        zIndex: 60,
        display: "flex",
        flexDirection: "column",
        backgroundColor: palette.paper,
        borderLeft: `1px solid ${palette.line2}`,
        boxShadow: `-24px 0 48px -32px ${palette.dockShadow}`,
      }}
    >
      {header}
      <SummaryStrip snapshot={snapshot} />
      {body}
    </View>
  )
}

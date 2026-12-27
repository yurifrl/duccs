import {
  DuckLimitsSchema, ModelRefSchema, TriggerSchema, isTriggerAvailable,
  type DuckSpec, type Routine,
} from "@duck/contracts"
import { field, link, modelName, type Action, type PanelRow } from "../panel"

/** Fields edit an isolated draft. A bundled definition exposes the same values without controls. */
export function profile(spec: DuckSpec, chooseModel: Action): PanelRow[] {
  function text(label: string, key: "name" | "title" | "description" | "instructions" | "replyStyle" | "color") {
    return field(label, spec[key] ?? "", spec.bundled ? undefined : value => {
      spec[key] = key === "name" ? value.trim() : value
    })
  }
  function toggle(label: string, key: "enabled" | "blind" | "wakesOnDucks" | "wakesDucks"): PanelRow {
    const on = spec[key] ?? (key === "enabled")
    return { text: `[${on ? "x" : " "}] ${label}`, select: spec.bundled ? undefined : () => { spec[key] = !on } }
  }
  const editModel = !spec.bundled && !spec.driver
  const rows: PanelRow[] = [
    text("Name", "name"), text("Title", "title"), text("Description", "description"),
    text("Instructions", "instructions"), text("Reply style", "replyStyle"), text("Color", "color"),
    toggle("Enabled for new channels", "enabled"), toggle("Blind to conversation history", "blind"),
    toggle("Listens to other ducks", "wakesOnDucks"), toggle("Wakes other ducks", "wakesDucks"),
    { text: `Model  ${modelName(spec.model)}`, select: editModel ? chooseModel : undefined },
  ]
  if (spec.model) {
    const model = spec.model
    const levels = [undefined, ...ModelRefSchema.shape.thinking.unwrap().options]
    rows.push({ text: `Thinking  ${model.thinking ?? "default"}`, select: editModel ? () => {
      model.thinking = levels[(levels.indexOf(model.thinking) + 1) % levels.length]
    } : undefined })
  }
  if (spec.driver) rows.push({ text: `Driver  ${spec.driver} · read-only` })
  rows.push({ text: `Capabilities · read-only  ${spec.capabilities.map(grant => grant.id).join(", ") || "none"}` })
  return rows
}

export function limits(spec: DuckSpec, invalid: () => void): PanelRow[] {
  const { limits } = spec
  function number(label: string, key: Exclude<keyof typeof limits, "compaction"> | keyof typeof limits.compaction) {
    const nested = key === "reserveTokens" || key === "keepRecentTokens"
    const value = nested ? limits.compaction[key] : limits[key]
    return field(label, String(value), spec.bundled ? undefined : text => {
      const patch = nested ? { compaction: { ...limits.compaction, [key]: Number(text) } } : { [key]: Number(text) }
      const next = DuckLimitsSchema.safeParse({ ...limits, ...patch })
      if (!text.trim() || !next.success) return invalid()
      spec.limits = next.data
    })
  }
  return [
    number("Max turns", "maxTurns"), number("Duck call depth", "duckCallDepth"), number("Timeout (ms)", "turnTimeoutMs"),
    number("Budget (USD)", "budgetUsd"), number("Reserve tokens", "reserveTokens"), number("Keep recent tokens", "keepRecentTokens"),
  ]
}

/** The built-in trigger variants each declare one text parameter. Plugin configs stay private. */
const triggers = TriggerSchema.options.flatMap(schema => {
  if ("config" in schema.shape) return []
  const kind = schema.shape.kind.value
  const param = Object.keys(schema.shape).find(key => key !== "kind")
  return param && isTriggerAvailable(kind) ? [{ kind, param }] : []
})

export function routineFields(routine: Routine, readOnly: boolean): PanelRow[] {
  const trigger = triggers.find(item => item.kind === routine.on.kind)
  const rows: PanelRow[] = [
    field("Routine name", routine.name, readOnly ? undefined : text => { routine.name = text.trim() }),
    field("Instruction", routine.instruction, readOnly ? undefined : text => { routine.instruction = text }),
    { text: `Trigger  ${routine.on.kind}`, tone: "heading" },
  ]
  if (!readOnly) {
    for (const { kind, param } of triggers) {
      rows.push(link(`[${kind === trigger?.kind ? "x" : " "}] ${kind}`, () => {
        if (kind !== trigger?.kind) routine.on = TriggerSchema.parse({ kind, [param]: "" })
      }))
    }
  }
  if (trigger) {
    const { kind, param } = trigger
    const current = Object.entries(routine.on).find(([key]) => key === param)?.[1]
    rows.push(field(param, typeof current === "string" ? current : "", readOnly ? undefined : text => {
      routine.on = TriggerSchema.parse({ kind, [param]: text })
    }))
  }
  return rows
}

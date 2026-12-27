import { SCHEMA_FORM_MAX_DEPTH, settingAt, withSetting, type CapabilityContributions } from "@duck/contracts"
import { z } from "zod"

type Config = Record<string, unknown>
type Primitive = string | number | boolean
type TextKind = "text" | "lines" | "integer" | "number"

/** Paths stay segmented for edits, even when a property name contains a dot. */
export type SettingField = {
  name: string
  path: string[]
  label: string
  description?: string
} & (
  | { kind: "object"; fields: SettingField[] }
  | { kind: "boolean" }
  | { kind: "choice"; multiple: boolean; options: Primitive[] }
  | { kind: TextKind }
)

function record(value: unknown): Config | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Config : undefined
}

/** The declared type, ignoring null in a union such as ["string", "null"]. */
function typeOf({ type }: Config): string | undefined {
  if (typeof type === "string") return type
  if (Array.isArray(type)) return type.find((entry) => typeof entry === "string" && entry !== "null")
}

/** Keep the actual primitive behind each label, including numeric and boolean choices. */
function choicesOf(schema: Config): Primitive[] {
  const values = new Set<Primitive>()
  function add(value: unknown) {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") values.add(value)
  }
  if (Array.isArray(schema.enum)) schema.enum.forEach(add)
  for (const union of [schema.oneOf, schema.anyOf]) {
    if (!Array.isArray(union)) continue
    for (const entry of union) {
      const option = record(entry)
      add(option?.const)
      if (Array.isArray(option?.enum)) option.enum.forEach(add)
    }
  }
  return [...values]
}

function fieldsOf(parent: Config, path: string[]): SettingField[] {
  const required = new Set(Array.isArray(parent.required) ? parent.required : [])
  const fields: SettingField[] = []
  for (const [name, value] of Object.entries(record(parent.properties) ?? {})) {
    const schema = record(value)
    if (!schema) continue
    const title = typeof schema.title === "string" ? schema.title : name.replace(/[_-]+/g, " ")
    const field = {
      name,
      path: [...path, name],
      label: required.has(name) ? `${title} *` : title,
      description: typeof schema.description === "string" ? schema.description : undefined,
    }
    const type = typeOf(schema)
    const nested = type === "object" || (type === undefined && record(schema.properties))
    if (nested && path.length < SCHEMA_FORM_MAX_DEPTH) {
      fields.push({ ...field, kind: "object", fields: fieldsOf(schema, field.path) })
    } else if (type === "boolean") {
      fields.push({ ...field, kind: "boolean" })
    } else {
      const multiple = type === "array"
      const options = choicesOf(multiple ? record(schema.items) ?? {} : schema)
      if (options.length) fields.push({ ...field, kind: "choice", multiple, options })
      else if (multiple) fields.push({ ...field, kind: "lines" })
      else if (type === "integer" || type === "number") fields.push({ ...field, kind: type })
      else fields.push({ ...field, kind: "text" })
    }
  }
  return fields
}

/** Registered groups keep their order. Fields outside them follow in schema order. */
export function settingsForm(schema: unknown, groups: CapabilityContributions["groups"] = []) {
  const root = record(schema) ?? {}
  const fields = fieldsOf(root, [])
  const byName = new Map(fields.map(field => [field.name, field]))
  const grouped = new Set(groups.flatMap(group => group.fields))
  return {
    heading: typeof root.title === "string" && root.title.length ? root.title : undefined,
    groups: groups.map(({ id, title, fields }) => ({
      id, title, fields: fields.flatMap(name => byName.get(name) ?? []),
    })),
    fields: fields.filter(field => !grouped.has(field.name)),
  }
}

export function fieldText(kind: TextKind, value: unknown): string {
  if (kind === "lines") {
    const held = Array.isArray(value) ? value : []
    return held.map(entry => typeof entry === "string" ? entry : JSON.stringify(entry)).join("\n")
  }
  if (kind === "number" || kind === "integer") return Number.isFinite(value) ? String(value) : ""
  return String(value ?? "")
}

/** A blank control clears the field. Invalid number input leaves the draft alone. */
export function editFieldText(kind: TextKind, text: string, change: (next: unknown) => void) {
  if (kind === "lines") {
    const entries = text.split("\n").map(line => line.trim()).filter(Boolean)
    change(entries.length ? entries : undefined)
  } else if (kind === "integer" || kind === "number") {
    if (!text.trim()) return change(undefined)
    const parsed = Number(text)
    if (Number.isFinite(parsed)) change(kind === "integer" ? Math.trunc(parsed) : parsed)
  } else change(text || undefined)
}

/** Toggling one choice preserves saved entries the current schema doesn't offer. */
export function toggleChoice(value: unknown, option: Primitive): unknown[] | undefined {
  const held = Array.isArray(value) ? value : []
  const next = held.includes(option) ? held.filter(entry => entry !== option) : [...held, option]
  return next.length ? next : undefined
}

/** The wire schema gives immediate hints. The server validates against the original module. */
export function fieldErrors(schema: Config, value: unknown): Record<string, string> {
  try {
    const parsed = z.fromJSONSchema(schema).safeParse(value ?? {})
    if (parsed.success) return {}
    return Object.fromEntries(parsed.error.issues.map(({ path, message }) => [path.join("."), message]))
  } catch {
    // Some custom schemas can be read only by the registering module.
    return {}
  }
}

/** Reset declared fields only, retaining opaque keys even inside a group. */
export function resetFields(schema: Config, value: unknown, defaults: unknown): unknown {
  const properties = record(schema.properties)
  if (!properties) return typeOf(schema) === "object" ? record(value) ?? defaults : defaults
  let next = value
  for (const [key, entry] of Object.entries(properties)) {
    const child = record(entry)
    if (!child) continue
    const current = settingAt(value, [key])
    const reset = resetFields(child, current, settingAt(defaults, [key]))
    if (reset !== undefined || current !== undefined) next = withSetting(next, [key], reset)
  }
  const remaining = record(next)
  return remaining && !Object.keys(remaining).length ? defaults : next
}

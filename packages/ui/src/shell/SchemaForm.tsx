import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { pressable, switchable } from "./pressable"

/**
 * A capability's config form (§3, §11): the host converts a capability's Zod
 * config to JSON Schema when it registers it, so the app knows no capability's
 * fields in advance. This reads the JSON Schema it is handed — objects, strings,
 * numbers, booleans, enums, arrays of either — and reports the whole config
 * upward on every change. It holds no state and understands no capability.
 */
export function SchemaForm({
  schema,
  value,
  onChange,
  disabled = false,
}: {
  schema: unknown
  value: unknown
  onChange: (next: unknown) => void
  disabled?: boolean
}) {
  const root = asNode(schema)
  const config = asRecord(value)
  const fields = root === undefined ? [] : propertiesOf(root)

  if (root === undefined || fields.length === 0) {
    return <Text {...NOTE}>this capability takes no settings</Text>
  }

  const required = requiredOf(root)

  return (
    <View gap={11}>
      {fields.map(([key, field]) => (
        <SchemaField
          key={key}
          name={key}
          schema={field}
          value={config[key]}
          required={required.has(key)}
          disabled={disabled}
          depth={0}
          onChange={(next) => onChange(withKey(asRecord(value), key, next))}
        />
      ))}
    </View>
  )
}

/** How deep a nested object schema may go before it is shown as raw JSON. */
const MAX_DEPTH = 3

type Node = Record<string, unknown>
type Primitive = string | number | boolean

const LABEL = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.94,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const NOTE = {
  fontFamily: "mono",
  fontSize: 9,
  lineHeight: "13px",
  fontWeight: "500",
  color: palette.faint,
} as const

const HINT = { ...NOTE, marginTop: 4 } as const

const FIELD = {
  marginTop: 5,
  minHeight: 30,
  paddingVertical: 6,
  paddingHorizontal: 9,
  backgroundColor: palette.card,
  borderWidth: 1,
  borderColor: palette.line2,
  borderRadius: 7,
  color: palette.ink,
  placeholderTextColor: palette.placeholder,
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "17px",
  outline: "none",
} as const

const CHIP = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "9.5px",
  fontWeight: "600",
  letterSpacing: 0.57,
  textTransform: "uppercase",
} as const

function asNode(value: unknown): Node | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Node) : undefined
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Set one key of a config, dropping it when the value is cleared. */
function withKey(record: Record<string, unknown>, key: string, next: unknown): Record<string, unknown> {
  if (next === undefined) {
    const copy = { ...record }
    delete copy[key]
    return copy
  }
  return { ...record, [key]: next }
}

/** The declared type, ignoring `null` in a union such as `["string", "null"]`. */
function typeOf(schema: Node): string | undefined {
  const declared = schema.type
  if (typeof declared === "string") return declared
  if (!Array.isArray(declared)) return undefined
  const first = declared.find((entry) => typeof entry === "string" && entry !== "null")
  return typeof first === "string" ? first : undefined
}

function propertiesOf(schema: Node): Array<[string, Node]> {
  const properties = asNode(schema.properties)
  if (properties === undefined) return []
  const out: Array<[string, Node]> = []
  for (const [key, value] of Object.entries(properties)) {
    const node = asNode(value)
    if (node !== undefined) out.push([key, node])
  }
  return out
}

function requiredOf(schema: Node): Set<string> {
  return new Set(Array.isArray(schema.required) ? schema.required.filter((key): key is string => typeof key === "string") : [])
}

/** The fixed values a schema allows, whether it says so with `enum` or `const`. */
function choicesOf(schema: Node): Primitive[] | undefined {
  const out: Primitive[] = []
  const push = (value: unknown) => {
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out.push(value)
  }
  if (Array.isArray(schema.enum)) schema.enum.forEach(push)
  for (const key of ["oneOf", "anyOf"] as const) {
    const union = schema[key]
    if (!Array.isArray(union)) continue
    for (const entry of union) {
      const option = asNode(entry)
      if (option === undefined) continue
      if (option.const !== undefined) push(option.const)
      if (Array.isArray(option.enum)) option.enum.forEach(push)
    }
  }
  return out.length === 0 ? undefined : [...new Set(out)]
}

/** A stored config value, read back as the primitive a chip stands for. */
function primitiveOf(value: unknown): Primitive | undefined {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? value : undefined
}

function Chip({
  label,
  value,
  selected,
  disabled,
  onPress,
}: {
  label: string
  value: Primitive
  selected: boolean
  disabled: boolean
  onPress: () => void
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label, selected)}
      aria-disabled={disabled}
      opacity={disabled ? 0.55 : 1}
      paddingVertical={5}
      paddingHorizontal={8}
      borderWidth={1}
      borderColor={selected ? palette.accentLine : palette.line2}
      borderRadius={5}
      backgroundColor={selected ? palette.accentSoft : palette.card}
    >
      <Text {...CHIP} color={selected ? palette.accentDark : palette.muted}>
        {String(value).replace(/[_-]+/g, " ")}
      </Text>
    </View>
  )
}

function SchemaField({
  name,
  schema,
  value,
  required,
  disabled,
  depth,
  onChange,
}: {
  name: string
  schema: Node
  value: unknown
  required: boolean
  disabled: boolean
  depth: number
  onChange: (next: unknown) => void
}) {
  const label = `${textOf(schema.title) ?? name.replace(/[_-]+/g, " ")}${required ? " *" : ""}`
  const hint = textOf(schema.description)
  const type = typeOf(schema)
  const choices = choicesOf(schema)
  const items = asNode(schema.items)

  const nested = type === "object" || (type === undefined && asNode(schema.properties) !== undefined)

  if (nested && depth < MAX_DEPTH) {
    const fields = propertiesOf(schema)
    const group = asRecord(value)
    const innerRequired = requiredOf(schema)
    if (fields.length === 0) {
      return (
        <View>
          <Text {...LABEL}>{label}</Text>
          <Text {...HINT}>no fields</Text>
        </View>
      )
    }
    return (
      <View>
        <Text {...LABEL}>{label}</Text>
        {hint === undefined ? null : <Text {...HINT}>{hint}</Text>}
        <View marginTop={7} padding={10} gap={11} borderWidth={1} borderColor={palette.line} borderRadius={8} backgroundColor={palette.paper2}>
          {fields.map(([key, field]) => (
            <SchemaField
              key={key}
              name={key}
              schema={field}
              value={group[key]}
              required={innerRequired.has(key)}
              disabled={disabled}
              depth={depth + 1}
              onChange={(next) => onChange(withKey(asRecord(value), key, next))}
            />
          ))}
        </View>
      </View>
    )
  }

  if (type === "boolean") {
    const checked = value === true
    return (
      <View flexDirection="row" alignItems="center" justifyContent="space-between" gap={10}>
        <View flex={1} minWidth={0}>
          <Text {...LABEL}>{label}</Text>
          {hint === undefined ? null : <Text {...HINT}>{hint}</Text>}
        </View>
        <View
          {...switchable(
            () => {
              if (!disabled) onChange(!checked)
            },
            label,
            checked,
          )}
          aria-disabled={disabled}
          opacity={disabled ? 0.55 : 1}
          flexDirection="row"
          alignItems="center"
          gap={6}
          paddingVertical={4}
          paddingHorizontal={7}
          borderWidth={1}
          borderColor={checked ? palette.accentLine : palette.line2}
          borderRadius={5}
          backgroundColor={checked ? palette.accentSoft : palette.card}
        >
          <Text {...CHIP} color={checked ? palette.accentDark : palette.faint}>
            {checked ? "on" : "off"}
          </Text>
        </View>
      </View>
    )
  }

  if (type === "array") {
    const held = Array.isArray(value) ? value : []
    const options = items === undefined ? undefined : choicesOf(items)
    if (options !== undefined) {
      const chosen = new Set(held.map(primitiveOf).filter((entry): entry is Primitive => entry !== undefined))
      return (
        <View>
          <Text {...LABEL}>{label}</Text>
          {hint === undefined ? null : <Text {...HINT}>{hint}</Text>}
          <View marginTop={6} flexDirection="row" flexWrap="wrap" gap={6}>
            {options.map((option) => (
              <Chip
                key={String(option)}
                label={`${label}: ${String(option)}`}
                value={option}
                selected={chosen.has(option)}
                disabled={disabled}
                onPress={() => {
                  const next = chosen.has(option)
                    ? held.filter((entry) => primitiveOf(entry) !== option)
                    : [...held, option]
                  onChange(next.length === 0 ? undefined : next)
                }}
              />
            ))}
          </View>
        </View>
      )
    }
    const lines = held.map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry))).join("\n")
    return (
      <View>
        <Text {...LABEL}>{label}</Text>
        {hint === undefined ? null : <Text {...HINT}>{hint}</Text>}
        <TextArea
          aria-label={label}
          value={lines}
          onChangeText={(next: string) => {
            const entries = next
              .split("\n")
              .map((line) => line.trim())
              .filter((line) => line.length > 0)
            onChange(entries.length === 0 ? undefined : entries)
          }}
          disabled={disabled}
          placeholder="one per line"
          {...FIELD}
          minHeight={54}
        />
      </View>
    )
  }

  if (choices !== undefined) {
    const current = primitiveOf(value)
    return (
      <View>
        <Text {...LABEL}>{label}</Text>
        {hint === undefined ? null : <Text {...HINT}>{hint}</Text>}
        <View marginTop={6} flexDirection="row" flexWrap="wrap" gap={6}>
          {choices.map((option) => (
            <Chip
              key={String(option)}
              label={`${label}: ${String(option)}`}
              value={option}
              selected={current === option}
              disabled={disabled}
              onPress={() => onChange(option)}
            />
          ))}
        </View>
      </View>
    )
  }

  if (type === "integer" || type === "number") {
    const shown = typeof value === "number" && Number.isFinite(value) ? String(value) : ""
    return (
      <View>
        <Text {...LABEL}>{label}</Text>
        {hint === undefined ? null : <Text {...HINT}>{hint}</Text>}
        <TextArea
          aria-label={label}
          value={shown}
          onChangeText={(next: string) => {
            const trimmed = next.trim()
            if (trimmed.length === 0) {
              onChange(undefined)
              return
            }
            const parsed = Number(trimmed)
            if (!Number.isFinite(parsed)) return
            onChange(type === "integer" ? Math.trunc(parsed) : parsed)
          }}
          disabled={disabled}
          placeholder={type === "integer" ? "whole number" : "number"}
          rows={1}
          {...FIELD}
        />
      </View>
    )
  }

  const shown = typeof value === "string" ? value : value === undefined || value === null ? "" : String(value)
  return (
    <View>
      <Text {...LABEL}>{label}</Text>
      {hint === undefined ? null : <Text {...HINT}>{hint}</Text>}
      <TextArea
        aria-label={label}
        value={shown}
        onChangeText={(next: string) => onChange(next.length === 0 ? undefined : next)}
        disabled={disabled}
        placeholder={type ?? "text"}
        {...FIELD}
      />
    </View>
  )
}

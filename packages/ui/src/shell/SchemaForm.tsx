import { editFieldText, fieldText, settingsForm, toggleChoice, type SettingField } from "@duck/client/capability-settings"
import { settingAt, withSetting, type CapabilityContributions } from "@duck/contracts"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import { Card, KICKER, Toggle, NOTE, FIELD, CHIP, LABEL } from "./page-parts"
import { pressable } from "./pressable"

/** Render registered settings in a sheet or, for providers, in a separate card. */
export function SchemaForm({
  schema,
  value,
  onChange,
  disabled = false,
  emptyNote = "this capability takes no settings",
  separated = false,
  groups = [],
  errors = {},
}: {
  schema: unknown
  value: unknown
  onChange: (next: unknown) => void
  disabled?: boolean
  emptyNote?: string
  separated?: boolean
  groups?: CapabilityContributions["groups"]
  errors?: Readonly<Record<string, string>>
}) {
  const form = settingsForm(schema, groups)
  if (!form.fields.length && !form.groups.some(group => group.fields.length)) {
    return <Text {...NOTE}>{emptyNote}</Text>
  }

  const render = (field: SettingField) => (
    <SchemaField key={field.name} field={field} value={value} disabled={disabled} errors={errors} onChange={onChange} />
  )
  if (form.groups.length) {
    return (
      <View gap={12}>
        {form.groups.map((group) => (
          <View key={group.id} gap={9}>
            <Text {...KICKER}>{group.title}</Text>
            {group.fields.map(render)}
          </View>
        ))}
        {form.fields.map(render)}
      </View>
    )
  }
  if (!separated) return <View gap={11}>{form.fields.map(render)}</View>

  return (
    <View borderTopWidth={1} borderTopColor={palette.line} paddingTop={14} marginTop={20}>
      {form.heading === undefined ? null : (
        <Text {...KICKER} marginBottom={11}>
          {form.heading}
        </Text>
      )}
      <Card pad={14}>
        {form.fields.map((field, index) => (
          <View
            key={field.name}
            borderTopWidth={index === 0 ? 0 : 1}
            borderTopColor={palette.line2}
            paddingVertical={11}
          >
            {render(field)}
          </View>
        ))}
      </Card>
    </View>
  )
}

const HINT = { ...NOTE, marginTop: 4 } as const

function Chip({
  label,
  value,
  selected,
  disabled,
  onPress,
}: {
  label: string
  value: string | number | boolean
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
  field,
  value,
  disabled,
  errors,
  onChange,
}: {
  field: SettingField
  value: unknown
  disabled: boolean
  errors: Readonly<Record<string, string>>
  onChange: (next: unknown) => void
}) {
  const { label, path } = field
  const current = settingAt(value, path)
  const update = (next: unknown) => onChange(withSetting(value, path, next))
  const error = errors[path.join(".")]
  const hint = error ?? field.description
  const feedback = error ? { ...HINT, color: palette.dangerFg, role: "alert" as const } : HINT
  const caption = (
    <>
      <Text {...LABEL}>{label}</Text>
      {hint === undefined ? null : <Text {...feedback}>{hint}</Text>}
    </>
  )

  if (field.kind === "object") {
    if (!field.fields.length) return (
      <View>
        <Text {...LABEL}>{label}</Text>
        <Text {...HINT}>no fields</Text>
      </View>
    )
    return (
      <View>
        {caption}
        <View marginTop={7} padding={10} gap={11} borderWidth={1} borderColor={palette.line} borderRadius={8} backgroundColor={palette.paper2}>
          {field.fields.map(child => (
            <SchemaField key={child.name} field={child} value={value} disabled={disabled} errors={errors} onChange={onChange} />
          ))}
        </View>
      </View>
    )
  }

  if (field.kind === "boolean") {
    const checked = current === true
    return (
      <View flexDirection="row" alignItems="center" justifyContent="space-between" gap={10}>
        <View flex={1} minWidth={0}>{caption}</View>
        <Toggle label={label} checked={checked} onToggle={() => update(!checked)} disabled={disabled} />
      </View>
    )
  }

  if (field.kind === "choice") {
    const selected = new Set(field.multiple ? (Array.isArray(current) ? current : []) : [current])
    return (
      <View>
        {caption}
        <View marginTop={6} flexDirection="row" flexWrap="wrap" gap={6}>
          {field.options.map(option => (
            <Chip
              key={JSON.stringify(option)}
              label={`${label}: ${String(option)}`}
              value={option}
              selected={selected.has(option)}
              disabled={disabled}
              onPress={() => update(field.multiple ? toggleChoice(current, option) : option)}
            />
          ))}
        </View>
      </View>
    )
  }

  return (
    <View>
      {caption}
      <TextArea
        aria-label={label}
        value={fieldText(field.kind, current)}
        onChangeText={(next: string) => editFieldText(field.kind, next, update)}
        disabled={disabled}
        {...FIELD}
        {...(field.kind === "lines" ? { placeholder: "one per line", minHeight: 54 } : field.kind === "text" ? {} : { rows: 1 })}
      />
    </View>
  )
}

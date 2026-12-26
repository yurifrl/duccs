import {
  type DuckTabs,
  type GrantedCapability,
  type RegisteredCapability,
  type SettingsView,
  settingAt,
  withSetting,
} from "@duck/contracts"
import { useMemo, useState } from "react"
import { Text, View } from "tamagui"
import { z } from "zod"

import { palette } from "../theme"
import { MONO, NOTE, Toggle, Verb } from "./page-parts"
import { Drawn, usePluginModule, ViewBoundary } from "./PluginTab"
import { SchemaForm } from "./SchemaForm"

type Config = Record<string, unknown>

export type CapabilitySettingsProps = {
  capabilities: readonly RegisteredCapability[]
  defaults: Readonly<Config>
  disabled: boolean
} & (
  | { scope: "defaults"; onChange(defaults: Config): void }
  | {
      scope: "grant"
      duckId: string
      grants: readonly GrantedCapability[]
      legacy: DuckTabs
      onChange(grants: GrantedCapability[], legacy: DuckTabs): void
    }
)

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

/** Reset the fields the module declares, retaining opaque keys even inside a group. */
export function resetFields(schema: Config, value: unknown, defaults: unknown): unknown {
  const properties = schema.properties
  if (!properties || typeof properties !== "object") return defaults
  let next = value
  for (const [key, child] of Object.entries(properties)) {
    const reset = resetFields(child, settingAt(value, [key]), settingAt(defaults, [key]))
    if (reset !== undefined || settingAt(value, [key]) !== undefined) next = withSetting(next, [key], reset)
  }
  return next && typeof next === "object" && !Object.keys(next).length ? defaults : next
}

function CustomSettings({ capability, input }: { capability: RegisteredCapability; input: SettingsView }) {
  const { url, module, error } = usePluginModule(capability.pluginId)
  const entry = module?.settings?.[capability.settingsEditor ?? ""]
  if (error || (module && !entry)) return <Text {...NOTE}>{error ?? "Settings editor unavailable"}</Text>
  if (!entry) return <Text {...NOTE}>Loading settings…</Text>
  return <ViewBoundary key={url}><Drawn entry={entry} input={input} /></ViewBoundary>
}

function Editor({ capability, value, form }: {
  capability: RegisteredCapability
  value: unknown
  form: CapabilitySettingsProps
}) {
  const { id, configSchema, pageTitles = [] } = capability
  const defaults = form.scope === "grant" ? form.defaults[id] : undefined
  const errors = useMemo(() => fieldErrors(configSchema, value), [configSchema, value])
  const legacy = form.scope === "grant" ? form.legacy.names : {}
  const change = (next: unknown, resolve?: string) => {
    if (form.disabled) return
    if (form.scope === "defaults") {
      const changed = { ...form.defaults, [id]: next }
      if (next === undefined) delete changed[id]
      form.onChange(changed)
      return
    }
    const names = { ...legacy }
    for (const { type, path } of pageTitles) {
      const before = settingAt(value, path)
      if (resolve === type || (before !== settingAt(next, path) && before === names[type]?.trim())) delete names[type]
    }
    form.onChange(form.grants.map((grant) => grant.id === id ? { id, config: next ?? {} } : grant), { names })
  }
  const input: SettingsView = {
    scope: form.scope, value, defaults, errors, onChange: change,
    ...(form.scope === "grant" ? { duckId: form.duckId } : {}),
  }
  return (
    <View gap={10} paddingTop={8} borderTopWidth={1} borderColor={palette.line2}>
      {capability.settingsEditor ? (
        <CustomSettings capability={capability} input={input} />
      ) : (
        <SchemaForm schema={configSchema} groups={capability.groups} value={value} onChange={change}
          errors={errors} disabled={form.disabled} />
      )}
      {errors[""] ? <Text color={palette.dangerFg}>{errors[""]}</Text> : null}
      {pageTitles.map(({ type, path }) => {
        const old = legacy[type]?.trim()
        const current = settingAt(value, path)
        if (!old || old === current) return null
        return (
          <View key={type} gap={5}>
            <Text {...NOTE}>Old {type} name “{old}” · {id} {current ? "uses “" + String(current) + "”" : "has no default"}</Text>
            <View flexDirection="row" flexWrap="wrap" gap={12}>
              <Verb label={"use “" + old + "” for " + id} disabled={form.disabled}
                onPress={() => change(withSetting(value, path, old), type)} />
              <Verb label="discard old name" disabled={form.disabled} onPress={() => change(value, type)} />
            </View>
          </View>
        )
      })}
      <View alignItems="flex-start">
        <Verb label="reset" disabled={form.disabled} onPress={() => change(resetFields(configSchema, value, defaults))} />
      </View>
    </View>
  )
}

/** The host owns the list, grant switches and pending changes in both settings screens. */
export function CapabilitySettings(form: CapabilitySettingsProps) {
  const [open, setOpen] = useState<string>()
  const { capabilities, disabled } = form
  const grants = form.scope === "grant" ? form.grants : []
  const registered = new Set(capabilities.map(({ id }) => id))
  const missing = grants.filter(({ id }) => !registered.has(id))
  function toggle(id: string, on: boolean) {
    if (disabled || form.scope !== "grant") return
    const next = on
      ? [...form.grants, { id, config: structuredClone(form.defaults[id] ?? {}) }]
      : form.grants.filter((entry) => entry.id !== id)
    form.onChange(next, form.legacy)
  }
  if (!capabilities.length && !missing.length) return <Text {...NOTE}>no capability is registered yet</Text>
  return (
    <View gap={8}>
      {capabilities.map((capability) => {
        const { id, description, actions } = capability
        const granted = grants.find((entry) => entry.id === id)
        const selected = form.scope === "defaults" || !!granted
        const expanded = selected && open === id
        return (
          <View key={id} padding={10} borderRadius={9} borderWidth={1} gap={8}
            borderColor={granted ? palette.accentLine : palette.line}>
            <View flexDirection="row" alignItems="center" gap={9}>
              {form.scope === "grant" && (
                <Toggle label={"capability " + id} checked={!!granted} disabled={disabled}
                  onToggle={() => toggle(id, !granted)} />
              )}
              <View flex={1} minWidth={0} gap={3}>
                <Text {...MONO}>{id}</Text>
                {description && <Text {...NOTE}>{description}</Text>}
                {!!actions?.length && <Text {...NOTE}>{actions.join(" · ")}</Text>}
              </View>
              {selected && <Verb label={expanded ? "close" : "configure"} disabled={false}
                onPress={() => setOpen(expanded ? undefined : id)} />}
            </View>
            {expanded && <Editor capability={capability} form={form}
              value={form.scope === "defaults" ? form.defaults[id] : granted?.config} />}
          </View>
        )
      })}
      {missing.map(({ id }) => (
        <View key={id} flexDirection="row" gap={12} padding={10}>
          <Text {...NOTE} flex={1}>{id} is unavailable. Its saved settings are preserved.</Text>
          <Verb label={"revoke " + id} disabled={disabled} onPress={() => toggle(id, false)} />
        </View>
      ))}
    </View>
  )
}

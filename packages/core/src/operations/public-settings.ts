import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { z } from "zod"

import {
  CommandError, pickableProviders, type Capability, type CommandPayloads, type CommandReplies,
  type Provider, type Settings,
} from "@duck/contracts"
import { configSchemaOf } from "../plugins/registrations"

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** A public schema can normalize values, but a stripped key was never editable. */
function keepsAllKeys(input: unknown, parsed: unknown): boolean {
  if (!record(input)) return true
  return record(parsed) && Object.keys(input).every(key =>
    Object.hasOwn(parsed, key) && keepsAllKeys(input[key], parsed[key]))
}

/** Only replace fields in the public projection. Preserve opaque siblings at every depth. */
function replaceVisible(original: unknown, visible: unknown, edited: unknown): unknown {
  if (!record(visible) && !record(edited)) return edited
  const output = record(original) ? { ...original } : {}
  const before = record(visible) ? visible : {}
  const after = record(edited) ? edited : {}
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const value = replaceVisible(output[key], before[key], after[key])
    if (value === undefined) delete output[key]
    else output[key] = value
  }
  return Object.keys(output).length ? output : undefined
}

/** Unbounded records and arbitrary JSON have no field boundary for safe readback. */
function bounded(field: z.ZodType): boolean {
  if (field instanceof z.ZodOptional || field instanceof z.ZodDefault) return bounded(field.unwrap() as z.ZodType)
  if (field instanceof z.ZodObject) {
    return !field.def.catchall && Object.values(field.shape).every(value => bounded(value as z.ZodType))
  }
  return field instanceof z.ZodString || field instanceof z.ZodBoolean || field instanceof z.ZodNumber || field instanceof z.ZodEnum
}

function publishedSchema(capability: Capability | undefined) {
  if (!capability?.publicSettings?.length || !(capability.configSchema instanceof z.ZodObject)) return
  const { publicSettings, configSchema } = capability
  const fields = Object.entries(configSchema.shape).filter(([name, field]) =>
    publicSettings.includes(name) && bounded(field as z.ZodType))
  if (fields.length) return z.object(Object.fromEntries(fields) as z.ZodRawShape)
}

function checked(schema: z.ZodObject | undefined, value: unknown) {
  const parsed = schema?.safeParse(value)
  if (!parsed?.success || !keepsAllKeys(value, parsed.data)) {
    throw new CommandError("invalid-settings", "Only published capability settings can be changed.")
  }
  return parsed.data
}

/** A grant without published fields travels as an empty object. Its real value never leaves the host. */
export function publicGrant(capability: Capability | undefined, saved: unknown) {
  const schema = publishedSchema(capability)
  const visible = schema?.safeParse(saved).data ?? {}
  function apply(input: unknown) {
    if (isDeepStrictEqual(input, visible)) return saved
    if (!schema) throw new CommandError("forbidden", "This grant has no editable settings.")
    return replaceVisible(saved, visible, checked(schema, input)) ?? {}
  }
  return { visible, apply }
}

/** Build both the form and its write authority from the currently registered capability fields. */
export function publicSettings(settings: Settings, providers: Provider[], registered: Readonly<Record<string, Capability>>) {
  const validators = new Map<string, z.ZodObject>()
  const capabilities: CommandReplies["settings.public"]["capabilities"] = []
  const capabilityDefaults: Record<string, unknown> = {}
  for (const capability of Object.values(registered)) {
    const { id, description, groups } = capability
    const schema = publishedSchema(capability)
    if (!schema) continue
    const saved = settings.capabilityDefaults[id]
    if (saved !== undefined) {
      const value = schema.safeParse(saved)
      if (!value.success) continue
      if (Object.keys(value.data).length) capabilityDefaults[id] = value.data
    }
    validators.set(id, schema)
    const visibleGroups = groups?.flatMap(group => {
      const names = group.fields.filter(name => Object.hasOwn(schema.shape, name))
      return names.length ? [{ ...group, fields: names }] : []
    })
    capabilities.push({ id, description, groups: visibleGroups, configSchema: configSchemaOf(schema) })
  }
  const models = pickableProviders(providers, settings).flatMap(provider =>
    provider.models.map(model => ({ provider: provider.id, model: model.id })))
  const snapshot = { defaultModel: settings.defaultModel, capabilityDefaults, capabilities, capabilityIds: Object.keys(registered), models }
  const revision = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex")

  function apply(input: CommandPayloads["settings.update"]): Settings {
    if (input.revision !== revision) throw new CommandError("conflict", "Settings changed. Reload before saving.")
    const { defaultModel } = input
    if (defaultModel && !isDeepStrictEqual(defaultModel, settings.defaultModel) &&
      !models.some(({ provider, model }) => provider === defaultModel.provider && model === defaultModel.model)) {
      throw new CommandError("invalid-settings", "Choose an available model.")
    }
    const edited = Object.fromEntries(Object.entries(input.capabilityDefaults).map(([id, value]) =>
      [id, checked(validators.get(id), value)]))
    const merged = replaceVisible(settings.capabilityDefaults, capabilityDefaults, edited)
    return { ...settings, defaultModel, capabilityDefaults: record(merged) ? merged : {} }
  }
  return { snapshot: { ...snapshot, revision }, apply }
}

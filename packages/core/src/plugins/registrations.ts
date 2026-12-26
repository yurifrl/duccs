import {
  CapabilityContributionsSchema,
  PLUGIN_REGISTRATION_KINDS,
  type Capability,
  type DuckDriver,
  type HookSubscription,
  type MarketSource,
  type PluginRegistrationKind,
  type PluginRegistrations,
  type PromptSection,
  type ProviderSource,
  type Renderer,
  type SaveTarget,
  type TabType,
  type TaskDefinition,
  type Tool,
  type TriggerKind,
} from "@duck/contracts"

import { z } from "zod"

import { isHookName } from "../hooks/bus"

/**
 * What plugins registered (§2): one table per kind, the ids a plugin was
 * granted, and the checks that run before any item is committed. A plugin
 * loads whole or not at all, so a refusal here leaves every table untouched.
 */

export interface RegistrationTables {
  drivers: Record<string, DuckDriver>
  tools: Record<string, Tool>
  capabilities: Record<string, Capability>
  renderers: Record<string, Renderer>
  tabTypes: Record<string, TabType>
  triggers: Record<string, TriggerKind>
  promptSections: Record<string, PromptSection>
  saveTargets: Record<string, SaveTarget>
  marketSources: Record<string, MarketSource>
  providers: Record<string, ProviderSource>
  tasks: Record<string, TaskDefinition>
}

/** The id lists a plugin reads back: what the host resolved so far (§2). */
export interface RegistrationIds {
  drivers: string[]
  tools: string[]
  capabilities: string[]
  renderers: string[]
  tabTypes: string[]
  triggers: string[]
  promptSections: string[]
  saveTargets: string[]
  marketSources: string[]
  providers: string[]
  hooks: string[]
  tasks: string[]
}

/** Every registration kind that commits into a table; hooks live on the bus. */
export type TableKind = Exclude<PluginRegistrationKind, "hooks">

/**
 * What a registration is keyed by: a tool by name, a renderer by the renderer it draws
 * (`json-render`, `openui`, `html`: what a duck's config and a surface name), everything else by id.
 */
const KEY_FIELD_BY_KIND: Record<PluginRegistrationKind, "id" | "name" | "renderer"> = {
  drivers: "id",
  tools: "name",
  capabilities: "id",
  renderers: "renderer",
  tabTypes: "id",
  triggers: "id",
  promptSections: "id",
  saveTargets: "id",
  marketSources: "id",
  providers: "id",
  hooks: "id",
  tasks: "id",
}

export function createTableSet(): RegistrationTables {
  return {
    drivers: {},
    tools: {},
    capabilities: {},
    renderers: {},
    tabTypes: {},
    triggers: {},
    promptSections: {},
    saveTargets: {},
    marketSources: {},
    providers: {},
    tasks: {},
  }
}

export function emptyIds(): RegistrationIds {
  return {
    drivers: [],
    tools: [],
    capabilities: [],
    renderers: [],
    tabTypes: [],
    triggers: [],
    promptSections: [],
    saveTargets: [],
    marketSources: [],
    providers: [],
    hooks: [],
    tasks: [],
  }
}

function tableFor(
  tables: RegistrationTables,
  kind: TableKind,
): Record<string, unknown> {
  return tables[kind] as unknown as Record<string, unknown>
}

export function configSchemaOf(schema: z.ZodTypeAny): Record<string, unknown> {
  return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>
}

/** Validate every contribution while registration is still reversible. */
function contributionError(capability: Capability, view?: string): string | undefined {
  const parsed = CapabilityContributionsSchema.safeParse(capability)
  if (!parsed.success) return parsed.error.message
  const { actions, groups, settingsEditor, editorExtensions, panels, pageTitles } = parsed.data
  if (!view && (settingsEditor || panels?.length || editorExtensions?.length)) {
    return `capability "${capability.id}" needs a plugin view`
  }
  const keys = [
    actions, groups?.map((group) => group.id), groups?.flatMap((group) => group.fields),
    panels?.map((panel) => panel.id), editorExtensions, pageTitles?.map((rule) => rule.type),
  ]
  if (keys.some((list) => list && new Set(list).size !== list.length)) {
    return `capability "${capability.id}" has a duplicate contribution`
  }
  if (!groups?.length && !pageTitles?.length) return
  const fields = groups?.flatMap((group) => group.fields.map((field) => [field])) ?? []
  fields.push(...(pageTitles ?? []).map((title) => title.path))
  try {
    const config = configSchemaOf(capability.configSchema)
    for (const path of fields) {
      let node = config
      for (const field of path) {
        const properties = node.properties as Record<string, Record<string, unknown>> | undefined
        if (!properties || !Object.hasOwn(properties, field)) {
          return `capability "${capability.id}" lacks config field "${path.join(".")}"`
        }
        node = properties[field]
      }
    }
  } catch {
    return `capability "${capability.id}" has no readable configuration schema`
  }
}

/**
 * Everything a plugin returned, checked before one item is committed: a kind
 * nobody knows, a missing key, an unknown hook name or a key another plugin
 * already holds is refused with the reason, and the plugin registers nothing.
 */
export function checkRegistrations(
  registrations: PluginRegistrations,
  tables: RegistrationTables,
  view?: string,
): string | undefined {
  if (typeof registrations !== "object" || registrations === null) {
    return "the module returned no registrations object"
  }
  for (const key of Object.keys(registrations)) {
    if (!(PLUGIN_REGISTRATION_KINDS as readonly string[]).includes(key)) {
      return `unknown registration kind "${key}"`
    }
  }
  const minted = new Set<string>()
  // A plugin may list a capability's tool flat as well; that is one registration,
  // not a second one, and the capability is what grants it (§2, §5).
  const flat = new Set<string>(
    ((registrations.tools ?? []) as readonly { name?: unknown }[])
      .map((tool) => tool.name)
      .filter((name): name is string => typeof name === "string"),
  )
  for (const kind of PLUGIN_REGISTRATION_KINDS) {
    const items = registrations[kind] as readonly Record<string, unknown>[] | undefined
    if (items === undefined) continue
    if (!Array.isArray(items)) return `"${kind}" is not an array`
    const keyField = KEY_FIELD_BY_KIND[kind]
    const table = kind === "hooks" ? undefined : tableFor(tables, kind)
    for (const item of items) {
      if (typeof item !== "object" || item === null) return `"${kind}" holds a non-object`
      if (kind === "hooks") {
        const subscription = item as unknown as HookSubscription
        if (!isHookName(subscription.hook)) {
          return `hook "${String(subscription.hook)}" is one nobody emits`
        }
        if (typeof subscription.handler !== "function") {
          return `hook "${subscription.hook}" has no handler function`
        }
        // Several plugins may serve one hook, so the name needs no further check.
        continue
      }
      const key = item[keyField]
      if (typeof key !== "string" || key.length === 0) {
        return `a ${kind} entry has no ${keyField}`
      }
      if (kind === "capabilities") {
        const error = contributionError(item as unknown as Capability, view)
        if (error) return error
        // A capability's tools register through it, and the tool table is the
        // one namespace the pipeline looks a call up in (§2, §5).
        for (const tool of (item as unknown as Capability).tools ?? []) {
          if (typeof tool?.name !== "string" || tool.name.length === 0) {
            return `a capability tool has no name`
          }
          if (flat.has(tool.name)) continue
          if (tool.name in tables.tools) return `tools "${tool.name}" is already registered`
          if (minted.has(`tools:${tool.name}`)) return `tools "${tool.name}" is registered twice`
          minted.add(`tools:${tool.name}`)
        }
      }
      if (table !== undefined && key in table) return `${kind} "${key}" is already registered`
      if (minted.has(`${kind}:${key}`)) return `${kind} "${key}" is registered twice`
      minted.add(`${kind}:${key}`)
    }
  }
  return undefined
}

/** Commits the table kinds of a checked plugin and records what it was granted. */
export function commitTables(
  registrations: PluginRegistrations,
  tables: RegistrationTables,
  registers: RegistrationIds,
): void {
  for (const kind of PLUGIN_REGISTRATION_KINDS) {
    if (kind === "hooks") continue
    const items = registrations[kind] as readonly Record<string, unknown>[] | undefined
    if (!items) continue
    const keyField = KEY_FIELD_BY_KIND[kind]
    const table = tableFor(tables, kind)
    for (const item of items) {
      const key = String(item[keyField])
      table[key] = item
      registers[kind].push(key)
    }
  }
  // A capability's tools are the plugin's tools too, so the call pipeline finds
  // them and unloading the plugin takes them away with it (§2, §5).
  for (const capability of Object.values(tables.capabilities)) {
    if (!registers.capabilities.includes(capability.id)) continue
    for (const tool of capability.tools) {
      if (tool.name in tables.tools) continue
      tables.tools[tool.name] = tool
      registers.tools.push(tool.name)
    }
  }
}

/** Removes the table kinds one plugin was granted; the hook names are the bus's. */
export function dropTables(tables: RegistrationTables, registers: RegistrationIds): void {
  for (const kind of PLUGIN_REGISTRATION_KINDS) {
    if (kind === "hooks") continue
    const table = tableFor(tables, kind)
    for (const key of registers[kind]) delete table[key]
  }
}

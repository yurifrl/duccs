import { isDeepStrictEqual } from "node:util"

import {
  type Capability,
  CommandError,
  type DocumentEnvelope,
  type DuckSpec,
  DuckSpecSchema,
  type GrantedCapability,
  pageTitleFor,
  settingAt,
  type Tab,
  tabNameOf,
  TabSchema,
  withSetting,
} from "@duck/contracts"

type Capabilities = Readonly<Record<string, Capability>>

export interface DuckGrant {
  capability: Capability
  config: unknown
}

/** Project a legacy document without touching it. Save consumes only unambiguous, equal names. */
export function normalizedSpec(spec: DuckSpec, capabilities: Capabilities, save = false): DuckSpec {
  const keys = Object.keys(spec.tabs.names)
  if (!keys.length) return spec
  const grants = [...spec.capabilities]
  const names = { ...spec.tabs.names }
  const declarations = grants.map(({ id }) => capabilities[id]?.pageTitles)
  // An unavailable producer may claim the same type when it returns.
  if (grants.some(({ id }) => !Object.hasOwn(capabilities, id))) return spec
  for (const key of keys) {
    const legacy = tabNameOf(spec, key)
    if (legacy === undefined) continue
    const matches = declarations.flatMap((rules, index) =>
      (rules ?? []).filter((rule) => rule.type === key).map(({ path }) => ({ index, path })),
    )
    if (matches.length !== 1) continue
    const { index, path } = matches[0]
    const grant = grants[index]
    const configured = settingAt(grant.config, path)
    if (configured === undefined) {
      grants[index] = { ...grant, config: withSetting(grant.config, path, legacy) }
    }
    const value = settingAt(grants[index].config, path)
    if (save && typeof value === "string" && value.trim() === legacy) delete names[key]
  }
  return { ...spec, capabilities: grants, tabs: { ...spec.tabs, names } }
}

export function grantDocument(document: DocumentEnvelope, capabilities: Capabilities): DocumentEnvelope {
  if (document.kind !== "duck-spec") return document
  const parsed = DuckSpecSchema.safeParse(document.body)
  return parsed.success ? { ...document, body: normalizedSpec(parsed.data, capabilities) } : document
}

/** Both prompt and tool resolution use the grant order, including the first owner of a tool. */
export function grantsFor(spec: DuckSpec, { capabilities }: { capabilities: Capabilities }): DuckGrant[] {
  return normalizedSpec(spec, capabilities).capabilities.flatMap((grant) => {
    const capability = capabilities[grant.id]
    return capability === undefined ? [] : [{ capability, config: grant.config }]
  })
}

/** Check the submitted object without stripping settings this build does not know. */
export function validateConfig(capability: Capability | undefined, value: unknown, previous?: unknown): void {
  if (!capability || isDeepStrictEqual(value, previous)) return
  const parsed = capability.configSchema.safeParse(value)
  if (parsed.success) return
  const old = previous === undefined ? undefined : capability.configSchema.safeParse(previous)
  const issues = parsed.error.issues.filter((issue) => {
    const path = issue.path.map(String)
    return !old?.error?.issues.some((prior) =>
      prior.code === issue.code && prior.message === issue.message &&
      isDeepStrictEqual(prior.path, issue.path) &&
      isDeepStrictEqual(settingAt(value, path), settingAt(previous, path)),
    )
  })
  if (issues.length) {
    const message = issues.map((issue) => [capability.id, ...issue.path].join(".") + " " + issue.message)
    throw new CommandError("invalid-settings", message.join("\n"))
  }
}

export function validatedSpec(spec: DuckSpec, previous: DuckSpec | undefined, capabilities: Capabilities): DuckSpec {
  const normalized = normalizedSpec(spec, capabilities, true)
  const before = new Map(previous?.capabilities.map(({ id, config }) => [id, config]))
  for (const { id, config } of normalized.capabilities) validateConfig(capabilities[id], config, before.get(id))
  return normalized
}

export function automaticPage(document: DocumentEnvelope | undefined, duckId: string): Tab | undefined {
  const tab = TabSchema.safeParse(document?.body).data
  return tab?.duckId === duckId && tab.producerId && tab.pinned !== true &&
    (tab.titleOrigin === "grant" || tab.titleOrigin === "fallback") ? tab : undefined
}

export function renamedPage(tab: Tab, grants: readonly GrantedCapability[], capabilities: Capabilities): Tab | undefined {
  if (!tab.producerId) return undefined
  const producers = grants.filter(({ id }) => id === tab.producerId)
  const rules = capabilities[tab.producerId]?.pageTitles?.filter(({ type }) => type === tab.type)
  if (producers.length !== 1 || rules?.length !== 1) return undefined
  const configured = settingAt(producers[0].config, rules[0].path)
  const next = pageTitleFor(tab.producerId, undefined, configured, tab.titleFallback)
  if (!next || (next.title === tab.title && next.titleOrigin === tab.titleOrigin)) return undefined
  return { ...tab, ...next }
}

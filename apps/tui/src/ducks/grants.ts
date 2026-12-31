import { isDeepStrictEqual } from "node:util"
import { fieldErrors, resetFields } from "@duck/client/capability-settings"
import type { CommandReplies, DuckSpec } from "@duck/contracts"
import { link, type PanelRow } from "../panel"
import { controls } from "../settings"

/** The draft holds only the host projection. A toggle keeps its unsaved values and grant order. */
export function grantEditor(spec: DuckSpec, settings: CommandReplies["settings.public"], invalid: () => void) {
  const { capabilities, capabilityIds, capabilityDefaults } = settings
  const fields = new Map(capabilities.map(capability => [capability.id, capability]))
  const available = new Set(capabilityIds ?? fields.keys())
  const held = new Map(spec.capabilities.map(grant => [grant.id, grant]))
  const initial = new Map(spec.capabilities.map(grant => [grant.id, grant.config]))
  const ids = new Set([...held.keys(), ...available])
  const active = new Set(held.keys())
  const ambiguous = held.size !== spec.capabilities.length

  function toggle(id: string) {
    if (!active.delete(id)) {
      active.add(id)
      if (!held.has(id)) held.set(id, { id, config: structuredClone(capabilityDefaults[id] ?? {}) })
    }
    spec.capabilities = [...held.values()].filter(grant => active.has(grant.id))
  }

  function rows(): PanelRow[] {
    if (ambiguous) return [{ text: "Duplicate grants · review in the app", tone: "warning" }]
    const items: PanelRow[] = [{ text: "Capabilities · changes apply when you save the duck", tone: "heading" }]
    if (!ids.size) items.push({ text: "No registered capabilities", tone: "subtle" })
    for (const id of ids) {
      const grant = active.has(id) ? held.get(id) : undefined
      const capability = fields.get(id)
      const note = !available.has(id) ? " · unavailable" : capability ? "" : " · private settings"
      items.push(link(`[${grant ? "x" : " "}] ${id}${note}`, () => toggle(id)))
      if (!grant || !capability) continue
      const change = (next: unknown) => { grant.config = next ?? {} }
      items.push({ text: `  ${capability.description}`, tone: "subtle" })
      items.push(...controls(capability, grant.config, change, invalid))
      items.push(link(`  Reset ${id} to defaults`, () => change(resetFields(capability.configSchema, grant.config, capabilityDefaults[id]))))
    }
    return items
  }

  function invalidGrant() {
    return spec.capabilities.find(({ id, config }) => {
      const capability = fields.get(id)
      return capability && !isDeepStrictEqual(config, initial.get(id)) && Object.keys(fieldErrors(capability.configSchema, config)).length
    })?.id
  }
  return { rows, invalidGrant }
}

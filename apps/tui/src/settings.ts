import { editFieldText, fieldErrors, fieldText, resetFields, settingsForm, toggleChoice, type SettingField } from "@duck/client/capability-settings"
import { settingAt, withSetting, type CommandReplies } from "@duck/contracts"
import type { Preferences } from "./config"
import { link, modelName, type Panel, type PanelRow } from "./panel"
import { defaults, preferenceKeys, preferences } from "./preferences"
import { request, type Client } from "./request"

type PublicSettings = CommandReplies["settings.public"]
type Capability = PublicSettings["capabilities"][number]
type Control = PanelRow & { step?: (direction: number) => void; reset?: () => void }

function cycle(text: string, count: number, current: number, choose: (index: number) => void): Control {
  const step = (direction: number) => {
    const start = current < 0 && direction < 0 ? 0 : current
    choose((start + direction + count) % count)
  }
  return { text: `${text}  ‹ ›`, step, select: () => step(1) }
}

// An absent override means the capability supplies its own defaults, even for required fields.
function errorsFor(capability: Capability, value: unknown) {
  return value === undefined ? {} : fieldErrors(capability.configSchema, value)
}

export function controls(capability: Capability, value: unknown, change: (value: unknown) => void, invalid: () => void) {
  const form = settingsForm(capability.configSchema, capability.groups)
  const rows: Control[] = []
  const errors = errorsFor(capability, value)
  function render(field: SettingField) {
    const label = "  ".repeat(field.path.length) + field.label
    const current = settingAt(value, field.path)
    const update = (next: unknown) => change(withSetting(value, field.path, next))
    if (field.kind === "object") {
      rows.push({ text: label, tone: "heading" })
      field.fields.forEach(render)
    } else if (field.kind === "boolean") {
      rows.push({ text: `${label}  [${current === true ? "x" : " "}]`, select: () => update(current !== true) })
    } else if (field.kind === "choice") {
      if (field.multiple) {
        rows.push({ text: label, tone: "heading" })
        for (const option of field.options) {
          const checked = Array.isArray(current) && current.includes(option)
          rows.push({ text: `    [${checked ? "x" : " "}] ${option}`, select: () => update(toggleChoice(current, option)) })
        }
      } else {
        const path = field.path.join(".")
        const missing = current === undefined && Object.hasOwn(errors, path)
        if (missing) errors[path] = `Choose ${field.options.join(" or ")} with ← or →`
        rows.push(cycle(`${label}  ${missing ? "Choose…" : current ?? "default"}`, field.options.length,
          field.options.findIndex(option => option === current), index => update(field.options[index])))
      }
    } else {
      const text = fieldText(field.kind, current)
      rows.push({
        text: `${label}  ${text || "default"}`,
        edit: {
          label: `${capability.id} · ${field.label}`, value: text,
          submit(input) {
            let accepted = false
            editFieldText(field.kind, input, next => { accepted = true; update(next) })
            if (!accepted) invalid()
          },
        },
      })
    }
  }
  for (const group of form.groups) {
    rows.push({ text: group.title, tone: "heading" })
    group.fields.forEach(render)
  }
  form.fields.forEach(render)
  for (const [path, message] of Object.entries(errors)) {
    rows.push({ text: `  ${path} ${message}`, tone: "warning" })
  }
  return rows
}

export function adjust(item: Control | undefined, key: string) {
  if (key === "left" || key === "right") item?.step?.(key === "left" ? -1 : 1)
}

/** Local preferences are independent of the room, host settings and provider credentials. */
export function preferencesPanel(store: Preferences, apply: () => void): Panel {
  let draft = store.current
  let notice = ""
  const dirty = () => preferenceKeys.some(key => draft[key] !== store.current[key])
  function reset() { draft = defaults; notice = "" }
  function save() {
    const failure = store.save(draft)
    notice = failure ?? `Saved config.yaml · ${draft.leader} shortcuts  F1 commands`
    if (!failure) apply()
  }
  function rows(): Control[] {
    const items = preferenceKeys.map(key => {
      const { label, choices } = preferences[key]
      const value = draft[key]
      const displayed = typeof value === "boolean" ? value ? "On" : "Off" : value
      return cycle(`${label}  ${displayed}`, choices.length, choices.findIndex(option => option === value), index => {
        draft = { ...draft, [key]: choices[index] }
        notice = ""
      })
    })
    items.push(link(dirty() ? "[s] Save · unsaved changes" : "[s] Save preferences", save), link("[x] Reset to defaults", reset),
      { text: "Local file", tone: "heading" }, { text: store.displayPath, tone: "subtle" })
    if (store.warning) items.push({ text: store.warning, tone: "warning" })
    return items
  }
  return {
    async load() {
      store.reload()
      draft = store.current
      notice = store.warning
      apply()
    },
    rows,
    hints: () => notice || "Enter or ‹ › change  s save  x reset  r reload  Esc chat",
    key(key, index) {
      if (key === "s") return save()
      if (key === "x") return reset()
      adjust(rows()[index], key)
    },
  }
}

/** Edit only the host's public projection. Save uses the revision that supplied the draft. */
export function settingsPanel(client: Client, openPreferences?: () => void): Panel {
  let data: PublicSettings | undefined
  let expanded: string | undefined
  let dirty = false
  let saving = false
  let notice = ""

  async function load(signal?: AbortSignal) {
    const next = await request(client, "settings.public", {}, signal).catch(error => {
      if (!openPreferences || !signal) throw error
      return undefined
    })
    signal?.throwIfAborted()
    data = next
    dirty = false
    notice = ""
    expanded = next?.capabilities.find(entry => entry.id === expanded)?.id ?? next?.capabilities[0]?.id
  }

  function edit(next: PublicSettings) {
    data = next
    dirty = true
    notice = ""
  }

  async function save() {
    if (!data || !dirty || saving) return
    const { revision, defaultModel, capabilityDefaults, capabilities } = data
    const invalid = capabilities.find(cap => Object.keys(errorsFor(cap, capabilityDefaults[cap.id])).length)
    if (invalid) {
      expanded = invalid.id
      notice = `Check ${invalid.id} before saving`
      return
    }
    saving = true
    try {
      await request(client, "settings.update", { revision, capabilityDefaults, ...(defaultModel && { defaultModel }) })
      dirty = false
      await load()
      notice = "Settings saved"
    } catch {
      notice = dirty ? "Save unconfirmed · r reload" : "Saved · r reload for current values"
    } finally {
      saving = false
    }
  }

  function rows(): Control[] {
    const local = openPreferences ? [link("TUI preferences  ›  Local to this terminal", () => {
      if (dirty) { notice = "Save shared settings with s or discard with r first"; return }
      return openPreferences()
    })] : []
    if (!data) return [...local, { text: "Settings unavailable · r reload", tone: "warning" }]
    const draft = data
    const { defaultModel, models, capabilityDefaults, capabilities } = draft
    const model = modelName(defaultModel)
    const selected = defaultModel ? models.findIndex(m => m.provider === defaultModel.provider && m.model === defaultModel.model) + 1 : 0
    const items: Control[] = [
      ...local,
      cycle(`Default model  ${model}`, models.length + 1, selected, index => {
        const choice = models[index - 1]
        edit({ ...draft, defaultModel: choice && { ...defaultModel, ...choice } })
      }),
      { text: "Capability defaults", tone: "author" },
      { text: "New grants inherit these settings. Existing ducks keep their own.", tone: "subtle" },
    ]
    for (const capability of capabilities) {
      const { id, description, configSchema } = capability
      const open = expanded === id
      const current = capabilityDefaults[id]
      const change = (next: unknown) => {
        const defaults = { ...capabilityDefaults, [id]: next }
        if (next === undefined) delete defaults[id]
        edit({ ...draft, capabilityDefaults: defaults })
      }
      const reset = () => change(resetFields(configSchema, current, undefined))
      items.push({ text: `${open ? "▾" : "▸"} ${id}`, tone: "link", reset,
        select: () => { expanded = open ? undefined : id } })
      if (!open) continue
      items.push({ text: `  ${description}`, tone: "subtle", reset })
      const fields = controls(capability, current, change, () => { notice = "Enter a finite number" })
      items.push(...fields.map(field => ({ ...field, reset })))
      items.push({ text: "  [x] Reset", tone: "link", select: reset, reset })
    }
    if (!capabilities.length) items.push({ text: "No public defaults available", tone: "subtle" })
    items.push({ text: dirty ? "[s] Save · unsaved changes" : "[s] Save · no changes", tone: dirty ? "link" : "subtle", select: save })
    if (notice) items.push({ text: notice, tone: notice === "Settings saved" ? "add" : "warning" })
    return items
  }

  return {
    load, rows,
    hints: () => notice || "Enter edit  ‹ › choose  x reset  s save  r reload",
    key(key, index) {
      if (key === "s") return save()
      const item = rows()[index]
      if (key === "x") item?.reset?.()
      adjust(item, key)
    },
  }
}

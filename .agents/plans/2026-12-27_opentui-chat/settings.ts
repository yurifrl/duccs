import {
  editFieldText, fieldErrors, fieldText, resetFields, settingsForm, toggleChoice, type SettingField,
} from "../../../packages/client/src/capability-settings"
import { settingAt, withSetting } from "../../../packages/contracts/src/duck"
import { CANVAS_RENDERERS } from "../../../packages/contracts/src/surface"
import { capabilities } from "./capabilities"

// This preview keeps its own settings for the life of the page. No credentials or disk access.
const initial = {
  model: "app default",
  defaults: { canvas: { renderer: CANVAS_RENDERERS[0] } },
  mcp: { transport: "stdio" },
  folders: { ducks: "~/Ducc/ducks", notes: "~/Ducc/notes" },
}
let saved: unknown = initial
let draft = saved
let look = "light"
const system = matchMedia("(prefers-color-scheme: dark)")
const night = {
  paper: "#202620", rail: "#191e19", box: "#131913", line: "#515c51", ink: "#f0eee4",
  sub: "#b8bcb2", green: "#98dfb7", wash: "#31473a", blue: "#96c7f0", rust: "#ffb38d", purple: "#d9b5f0",
}

function applyLook() {
  const dark = look === "dark" || (look === "system" && system.matches)
  const style = document.documentElement.style
  style.colorScheme = dark ? "dark" : "light"
  for (const [key, value] of Object.entries(night)) style.setProperty(`--${key}`, dark ? value : "")
}

// Only fixed labels enter this template. Registration metadata and edits use DOM properties.
function field(label: string, name: string, choices?: readonly string[]) {
  const control = choices
    ? `<select name="${name}">${choices.map(option => `<option>${option}</option>`).join("")}</select>`
    : `<input name="${name}" class="grow" size="14" placeholder="Use default" spellcheck="false">`
  return `<label class="choice"><span>${label}</span><span class="push"></span>${control}</label>`
}

function capability(definition: typeof capabilities[number], onChange: () => void) {
  const { id, configSchema, groups, description } = definition
  const path = ["defaults", id]
  const value = () => settingAt(draft, path)
  const form = settingsForm(configSchema, groups)
  const row = document.createElement("details")
  row.name = "capabilities"
  row.open = definition === capabilities[0]
  row.innerHTML = `<summary class="choice" style="cursor:pointer"><b class="green"></b><span class="push status"></span></summary>
    <fieldset style="border:1px solid var(--line);margin:.2rem 0 .5rem;min-width:0">
      <legend class="dim"></legend><div></div><small role="alert" class="rust"></small>
      <button type="button" class="link">Reset</button>
    </fieldset>`
  row.querySelector("b")!.textContent = id
  row.querySelector("legend")!.textContent = description || `${id} defaults`
  const action = row.querySelector(".status")!
  const toggle = () => { action.textContent = row.open ? "− Close" : "+ Configure" }
  row.ontoggle = toggle
  toggle()
  const controls = row.querySelector("div")!
  const feedback = row.querySelector("small")!
  function validate() {
    const errors = fieldErrors(configSchema, value())
    feedback.textContent = Object.entries(errors).map(([key, message]) => `${key} ${message}`).join(" · ")
  }
  function heading(text: string) {
    const label = document.createElement("small")
    label.textContent = text
    controls.append(label)
  }
  function render(field: SettingField) {
    if (field.kind === "object") {
      heading(field.label)
      field.fields.forEach(render)
      return
    }
    const current = () => settingAt(value(), field.path)
    const change = (next: unknown) => {
      draft = withSetting(draft, [...path, ...field.path], next)
      validate()
      onChange()
    }
    const name = [id, ...field.path].join(".")
    const label = document.createElement("label")
    label.className = "choice"
    label.textContent = field.label
    label.title = field.description ?? ""
    controls.append(label)
    if (field.kind === "choice" && !field.multiple) {
      const select = document.createElement("select")
      select.name = name
      select.className = "push"
      select.add(new Option("Use default", ""))
      field.options.forEach(option => select.add(new Option(String(option))))
      select.selectedIndex = 1 + field.options.findIndex(option => option === current())
      select.onchange = () => change(field.options[select.selectedIndex - 1])
      label.append(select)
    } else if (field.kind === "boolean" || field.kind === "choice") {
      const held = current()
      for (const option of field.kind === "boolean" ? [true] : field.options) {
        const item = field.kind === "boolean" ? label : document.createElement("label")
        if (item !== label) {
          item.className = "choice"
          item.textContent = String(option)
          controls.append(item)
        }
        const input = document.createElement("input")
        input.type = "checkbox"
        input.className = "push"
        input.name = name
        input.checked = Array.isArray(held) ? held.includes(option) : held === option
        input.oninput = () => change(field.kind === "boolean" ? input.checked : toggleChoice(current(), option))
        item.append(input)
      }
    } else {
      const input = document.createElement(field.kind === "lines" ? "textarea" : "input")
      input.name = name
      input.className = "grow"
      input.placeholder = field.kind === "lines" ? "One per line" : "Use default"
      input.value = fieldText(field.kind, current())
      input.oninput = () => editFieldText(field.kind, input.value, change)
      label.append(input)
    }
  }
  function refresh() {
    controls.replaceChildren()
    for (const group of form.groups) {
      heading(group.title)
      group.fields.forEach(render)
    }
    form.fields.forEach(render)
    validate()
  }
  const reset = row.querySelector("button")!
  reset.setAttribute("aria-label", `Reset ${id} defaults`)
  reset.onclick = () => {
    draft = withSetting(draft, path, resetFields(configSchema, value(), settingAt(initial, path)))
    refresh()
    onChange()
  }
  return { row, refresh }
}

export function showSettings(pane: HTMLElement, status: (s: string) => void) {
  const form = document.createElement("form")
  form.autocomplete = "off"
  form.innerHTML = `
    <section class="section">
      <div class="line"><span class="label">LOOK</span><div class="line push">
        ${["system", "light", "dark"].map(mode => `<label><input type="radio" name="look" value="${mode}"> ${mode}</label>`).join("")}
      </div></div>
      ${field("Default model", "model", ["app default", "Claude Code · Sonnet", "Codex · GPT-5"])}
    </section>
    <section class="section">
      <h3 class="label">CAPABILITY DEFAULTS</h3>
      <div class="defaults"></div>
      <p class="hint">New grants start with these settings. Existing ducks keep their own.</p>
    </section>
    <details class="section"><summary class="label" style="cursor:pointer">MCP SERVERS &amp; FOLDERS</summary>
      ${field("local-docs transport", "mcp.transport", ["stdio", "http"])}
      ${field("Duck files", "folders.ducks")}${field("Save folders · notes", "folders.notes")}
      <p class="hint">Sample paths only. No server runs in this mock.</p>
    </details>
    <div class="section line"><button type="submit" class="primary">Save</button>
      <button type="button" class="run">Reload</button><small class="push"></small></div>`
  const state = form.querySelector("small")!
  const changed = () => { state.textContent = "Unsaved changes" }
  const controls = form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")
  const sections = capabilities.map(definition => capability(definition, changed))
  form.querySelector(".defaults")!.append(...sections.map(section => section.row))
  function refresh() {
    for (const input of controls) {
      if (input instanceof HTMLInputElement && input.type === "radio") input.checked = look === input.value
      else input.value = String(settingAt(draft, input.name.split(".")) ?? "")
    }
    for (const section of sections) section.refresh()
    state.textContent = draft === saved ? "This preview only" : "Unsaved changes"
  }
  for (const input of controls) {
    input.addEventListener(input.type === "text" ? "input" : "change", () => {
      if (input.name === "look") {
        look = input.value
        system.onchange = look === "system" ? applyLook : null
        applyLook()
        status(`Look · ${look} · applied immediately`)
        return
      }
      draft = withSetting(draft, input.name.split("."), input.value || undefined)
      changed()
    })
  }
  form.querySelector<HTMLButtonElement>("button.run")!.onclick = () => {
    draft = saved
    refresh()
    status("Reloaded saved settings")
  }
  form.onsubmit = event => {
    event.preventDefault()
    const invalid = sections.find(({ row }) => row.querySelector("[role=alert]")?.textContent)
    if (invalid) {
      invalid.row.open = true
      invalid.row.querySelector("summary")?.focus()
      status("Check the highlighted settings before saving")
      return
    }
    saved = draft
    refresh()
    status("Settings saved for this preview")
  }
  refresh()
  pane.replaceChildren(form)
}

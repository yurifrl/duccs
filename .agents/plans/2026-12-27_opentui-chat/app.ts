// Offline interaction model. All sends end at the in-memory transcript below.
import { operations } from "../../../packages/contracts/src/index"
import { applyChoice, composerKey, composerMenu, fileChoices, type ComposerMenu } from "../../../packages/client/src/composer"
import { createMessageDrafts } from "../../../packages/client/src/drafts"
import { blockAlternative } from "../../../plugins/capabilities/src/blocks/alternatives"
import { showFiles, filesOf } from "./files"
import { showSettings } from "./settings"

const el = (id: string) => document.getElementById(id)!
const draft = el("draft") as HTMLTextAreaElement
const popup = el("popup") as HTMLDialogElement
const feed = el("feed")
const pane = el("pane")
const esc = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
const button = (action: string, label: string, style = "") => `<button class="${style}" data-do="${esc(action)}">${label}</button>`
const ducks = [
  { id: "syntax", name: "Syntax", role: "Explains code" },
  { id: "canvas", name: "Canvas", role: "Draws diagrams" },
]
const graph = blockAlternative({ type: "data-diagram", data: {
  kind: "flow", svg: "<svg/>", nodes: ["Seen before?", "skip it", "add it to the shelf"].map(label => ({ id: label, label })),
  edges: [{ from: "Seen before?", to: "skip it", label: "yes" }, { from: "Seen before?", to: "add it to the shelf", label: "no" }],
} })!.text
const pages = [
  { title: "One pass through the shelf", body: graph },
  { title: "Example input", body: "Input      A  B  A  C\nKeep       A  B     C\n\nThe second A is already on the shelf." },
]
interface Line { author: string; time: string; text: string; page?: number; files?: string[] }
interface Channel {
  name: string
  log: Line[]
  hideChat?: boolean
  selection?: [number, number]
  scroll?: number
}
const channels: Channel[] = ["reading-the-loop", "go-basics", "scratch"].map(name => ({ name, log: [] }))
channels[0].log.push(
  { author: "You", time: "09:41", text: "@Syntax Why does the same book end up on the shelf twice?" },
  { author: "Syntax", time: "09:42", text: "The loop adds every book it sees. Check the ID before adding it, then remember the IDs you keep." },
  { author: "You", time: "09:43", text: "@Canvas Show me what happens when the ID repeats." },
  { author: "Canvas", time: "09:43", text: "The second copy takes the first path.", page: 0 },
  { author: "Syntax", time: "09:44", text: "Try A, B, A, C. You should get A, B, C in that order.", files: ["~/Code/shelf/shelf.go"] },
)
channels[1].log.push({ author: "Syntax", time: "09:14", text: "What would you like to learn about Go?" })
let room = channels[0]
let section = "Chat"
let page = -1
let menu: ComposerMenu | undefined
const drafts = createMessageDrafts()
const duckName = (id: string) => ducks.find(duck => duck.id === id)?.name ?? id
const fileName = (path: string) => path.split("/").pop() || path
function composer() {
  const channel = room
  return drafts.inRoom(channel.name, async payload => {
    const { text, refs } = operations["message.post"].input.parse(payload)
    const mentions = refs?.filter(ref => ref.kind === "duck").map(ref => `@${duckName(ref.id)}`) ?? []
    const files = refs?.filter(ref => ref.kind === "file").map(ref => ref.id)
    const missing = mentions.filter(mention => !text.includes(mention))
    channel.log.push({ author: "You", time: "now", text: [...missing, text].join(" ").trimEnd(), files })
    return { ok: true, payload: { messageId: payload.sendId, logEpoch: payload.logEpoch } }
  })
}
let selected = 0
const status = (text: string) => { el("status").textContent = text }
const hints = () => { el("status").innerHTML = '<kbd>Alt 1–4</kbd> views　<kbd>i</kbd> compose　<span class="optional"><kbd>Esc</kbd> back　<kbd>↑ ↓</kbd> move</span>' }

function navigation() {
  const count = filesOf(room.name).filter(f => f.watched).length
  el("title").textContent = `# ${room.name}`
  el("tabs").innerHTML = ["Chat", "Files", "Pages", "Settings"].map((tab, i) =>
    `<button aria-pressed="${section === tab}" data-do="${tab}"><span>${i+1}</span> ${tab}</button>`).join("")
  el("rail").innerHTML = `<section><h2>CHANNELS</h2>${channels.map((item,i) => button(`room:${i}`,
    `<span>#</span><span class="short grow">${esc(item.name)}</span><small>${item.log.length}</small>`, item === room ? "current" : "")).join("")}
    ${button("new", "+ New channel", "dim")}</section>
    <section><h2>IN THIS CHANNEL</h2>${ducks.map(({name}) => button(`duck:${name}`, `<span class="green">●</span> ${name}`)).join("")}</section>
    <section><h2>WORKSPACE</h2>${button("Files", `Watching <span class="push">${count}</span>`)}${button("Pages", `Pages <span class="push">${room === channels[0] ? pages.length : 0}</span>`)}</section>
    <div class="fill rail-end">${button("Settings", "⚙ Settings")}<div class="navrow dim">Local workspace</div></div>`
}

function transcript() {
  const messages = el("messages")
  messages.innerHTML = '<div class="day">Today</div>' + room.log.map(line => {
    const tone = line.author === "You" ? "blue" : line.author === "Syntax" ? "green" : "purple"
    const detail = line.page === undefined ? "" : `<pre class="quote">${esc(pages[line.page].body)}</pre>${button("page:"+line.page, "↗ " + pages[line.page].title + " · v1")}`
    const initials = line.author === "You" ? "ME" : line.author.slice(0, 2).toUpperCase()
    return `<article class="message"><span aria-hidden="true" class="initials ${tone}">${initials}</span><div>
      <div class="meta"><b class="${tone}">${esc(line.author)}</b>${line.author === "You" ? "" : "<small>DUCK</small>"}<time>${line.time}</time></div>
      <p>${esc(line.text).replace(/@(Syntax|Canvas)\b/g, '<span class="tag">@$1</span>')}</p>${detail}
      ${(line.files ?? []).map(file => button(`inspect:${encodeURIComponent(file)}`, "↗ " + esc(fileName(file)))).join(" ")}</div></article>`
  }).join("")
  if (!room.log.length) messages.innerHTML += '<p class="event">Start the conversation below. Type @ to choose a duck.</p>'
  el("recipient").textContent = `Message #${room.name}`
  draft.value = composer().draftFor().text
  if (room.selection) draft.setSelectionRange(...room.selection)
  references()
  feed.scrollTop = room.scroll ?? 0
}

// A hidden feed reports zero scroll, even when the reader was midway through a chat.
feed.onscroll = () => {
  if (feed.clientHeight) room.scroll = feed.scrollTop
}

function layout() {
  const split = section !== "Chat"
  el("body").classList.toggle("split", split)
  el("panel").hidden = el("chatbar").hidden = !split
  el("chat").hidden = split && !!room.hideChat
  el("chatbar").innerHTML = `<b>Chat</b>${button("Chat", "Expand ↗", "push")}`
  el("panelbar").innerHTML = `<b>${section}</b><button id="toggle-chat" class="push" data-do="toggle-chat">${room.hideChat ? "Show chat" : "Hide chat"}</button>${button("Chat", "Esc  Close ×", "green")}`
  if (feed.clientHeight) feed.scrollTop = room.scroll ?? 0
}

function openSection(next: string, inspectPath?: string) {
  section = next
  el("rail").classList.remove("open")
  el("suggest").hidden = true
  layout()
  pane.replaceChildren()
  pane.scrollTop = 0
  navigation()
  hints()
  if (next === "Files") showFiles(pane, room.name, text => { navigation(); status(text) }, inspectPath)
  if (next === "Settings") showSettings(pane, status)
  if (next === "Pages") {
    if (room !== channels[0]) pane.textContent = "No pages in this channel yet."
    else if (page < 0) pane.innerHTML = pages.map((item,i) => button("page:"+i, `↗ ${item.title} <small class="push">v1</small>`, "choice")).join("")
    else pane.innerHTML = `${button("Pages", "← All pages", "link")}<section class="section"><h2>${pages[page].title}</h2><pre class="message">${esc(pages[page].body)}</pre></section>`
  }
  if (next === "Chat") draft.focus()
  else if (!inspectPath) pane.querySelector<HTMLElement>("button,select,input")?.focus({preventScroll:true})
}

function switchRoom(next: Channel) {
  room.selection = [draft.selectionStart, draft.selectionEnd]
  room = next
  openSection("Chat")
  transcript()
}

function references() {
  const { refs } = composer().draftFor()
  el("ref").hidden = !refs.length
  el("ref").innerHTML = refs.map(({ kind, id }, i) => button(`drop:${i}`, `${kind === "duck" ? "@" + esc(duckName(id)) : esc(fileName(id))} ×`, "link")).join("　")
}
const paths = () => filesOf(room.name).map(f => f.path)
function suggest() {
  el("suggest").hidden = !menu?.items.length
  if (!menu) return
  el("suggest").innerHTML = `<div class="navrow label">${esc(menu.title.toUpperCase())}</div>` + menu.items.map((item,i) =>
    button("pick:"+i, `${item.kind === "duck" ? "@" : ""}${esc(item.label)} · ${esc(item.desc)}`, selected === i ? "current" : "")).join("")
  el("suggest").querySelector(".current")?.scrollIntoView({block:"nearest"})
}
function pick(i: number) {
  const item = menu?.items[i]
  if (!menu || !item) return
  const editor = composer()
  const choice = applyChoice(draft.value, editor.draftFor().refs, menu, item)
  editor.updateDraft(choice)
  draft.value = choice.text
  references()
  el("suggest").hidden = true
  draft.setSelectionRange(choice.caret, choice.caret)
  if (choice.openFiles) return openSection("Files")
  draft.focus()
}
function insert(text: string) {
  if (!draft.offsetWidth) openSection("Chat")
  draft.focus()
  const gap = /\S$/.test(draft.value.slice(0,draft.selectionStart)) ? " " : ""
  draft.setRangeText(gap+text,draft.selectionStart,draft.selectionEnd,"end")
  draft.dispatchEvent(new Event("input"))
}
function complete() {
  selected = 0
  menu = draft.selectionStart === draft.selectionEnd
    ? composerMenu(draft.value, draft.selectionStart, ducks, paths())
    : undefined
  suggest()
}
draft.oninput = () => {
  composer().updateDraft({ text: draft.value })
  complete()
}
draft.onselectionchange = () => {
  if (document.activeElement !== draft || el("suggest").hidden) return
  if (draft.selectionStart !== menu?.end || draft.selectionEnd !== menu.end) complete()
}
draft.onkeydown = event => {
  if (event.isComposing) return
  const count = el("suggest").hidden ? 0 : menu?.items.length ?? 0
  const key = composerKey(event.key, event.shiftKey, selected, count)
  if (!key) return
  event.preventDefault()
  if (typeof key === "object") { selected = key.move; suggest() }
  else if (key === "dismiss") el("suggest").hidden = true
  else if (key === "pick") pick(selected)
  else (el("compose") as HTMLFormElement).requestSubmit()
}
el("compose").onsubmit = async event => {
  event.preventDefault()
  const reply = await composer().post(0)
  if (!reply?.ok) return draft.focus()
  el("suggest").hidden = true
  room.scroll = 0
  navigation(); transcript(); draft.focus(); status("Added to the mock conversation only")
}

function dialog(content: string) {
  popup.innerHTML = content
  popup.showModal()
}
function action(name: string) {
  const [type, value] = name.split(":")
  if (type === "menu") return el("rail").classList.toggle("open")
  if (type === "room") return switchRoom(channels[Number(value)])
  if (type === "inspect") return openSection("Files", decodeURIComponent(value))
  if (type === "toggle-chat") {
    room.hideChat = !room.hideChat
    layout()
    return room.hideChat ? el("toggle-chat").focus() : draft.focus()
  }
  if (type === "page") { page = Number(value); return openSection("Pages") }
  if (type === "duck") { el("rail").classList.remove("open"); insert(`@${value}`); return pick(0) }
  if (type === "attach") {
    const items = fileChoices(paths())
    if (!items.length) return openSection("Files")
    menu = { title: "pick a file", start: draft.selectionStart, end: draft.selectionStart, items }
    selected = 0
    draft.focus()
    return suggest()
  }
  if (type === "mention") return insert("@")
  if (type === "pick") return pick(Number(value))
  if (type === "drop") {
    const editor = composer()
    editor.updateDraft({ refs: editor.draftFor().refs.filter((_, i) => i !== Number(value)) })
    references()
    return draft.focus()
  }
  if (type === "close") return popup.close()
  if (type === "keys") return dialog(`<h2>Keyboard</h2><pre>Alt 1–4    Chat / Files / Pages / Settings\ni          Focus message\n@          Mention a duck\n/files     Attach a file\nEnter      Send or select\nShift ↵    New line\nTab        Next control\nSpace      Toggle selection\nEsc        Back</pre><div class="line">${button("close","Close", "run")}</div>`)
  if (type === "new") {
    dialog('<h2>New channel</h2><form><label>Channel name<input required maxlength="40" autofocus></label><div class="line"><button class="primary">Create</button><button type="button" data-do="close">Cancel</button></div></form>')
    popup.querySelector("form")!.onsubmit = event => {
      event.preventDefault()
      const name = popup.querySelector("input")!.value.trim()
      if (!name) return
      const known = channels.find(c=>c.name === name)
      const next = known ?? { name, log: [] }
      if (!known) channels.push(next)
      popup.close(); switchRoom(next)
    }
    return
  }
  page = -1
  openSection(type)
}
document.addEventListener("click", event => {
  const target = (event.target as Element).closest<HTMLElement>("[data-do]")
  if (target) { event.preventDefault(); action(target.dataset.do!) }
})
document.addEventListener("keydown", event => {
  if (document.querySelector("dialog[open]") || event.defaultPrevented) return
  if (event.altKey && /^Digit[1-4]$/.test(event.code)) {
    event.preventDefault(); return action(["Chat","Files","Pages","Settings"][Number(event.code.at(-1))-1])
  }
  if (event.key === "Escape") {
    if (el("rail").classList.contains("open")) return action("menu")
    if (section !== "Chat") return action("Chat")
    return draft.blur()
  }
  const target = event.target as HTMLElement
  if (target.matches("input,textarea,select")) return
  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault()
    const step = event.key === "ArrowUp" ? -1 : 1
    const list = target.closest("#pane,#rail,#tabs")
    if (!list) return feed.scrollBy({ top: step * 48 })
    const items = Array.from(list.querySelectorAll<HTMLElement>("button:not(:disabled),summary"))
      .filter(item => item.offsetWidth > 0)
    items[items.indexOf(target) + step]?.focus()
    return
  }
  if (event.key === "?") action("keys")
  if (event.key === "i") { event.preventDefault(); draft.offsetWidth ? draft.focus() : action("Chat") }
})
openSection("Chat")
transcript()

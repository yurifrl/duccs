import { TextareaRenderable, TextRenderable, type CliRenderer, type KeyEvent, type PasteEvent } from "@opentui/core"
import { safeText } from "./cells"
import { roomLabel, YOU_AUTHOR, type Room, type WorkspaceCommand } from "@duck/contracts"
import { CommandMenu } from "./commands"
import { shortcuts } from "./shortcuts"
import type { Preferences } from "./config"
import { defaults } from "./preferences"
import { preferencesPanel } from "./settings"
import { Composer } from "./composer"
import { Controls } from "./controls"
import { editingKeyBindings } from "./editing"
import { exportPanel } from "./exports"
import { filesPanel } from "./files"
import { libraryPanel } from "./library"
import { managementCommands } from "./management"
import type { Panel, PanelEdit } from "./panel"
import { Reader } from "./reader"
import { type Client, request } from "./request"
import { chatFeedback, dimensions, fieldColors, fieldLayout, paper, screen, type Frame } from "./screen"
import { threadsPanel } from "./threads"
import type { Views } from "./views"

const keyName = (key: KeyEvent) => key.ctrl ? `ctrl+${key.name}` : key.meta ? `alt+${key.name}`
  : key.shift && key.name === "g" ? "G" : key.name

/** Owns just one native input. Focusing it hands ordinary keys, paste and undo to OpenTUI. */
export function terminal(renderer: CliRenderer, client: Client, quit: () => void, views: Views, preferences?: Preferences) {
  const mono = !!process.env.NO_COLOR
  const background = mono ? undefined : paper
  const pane = new TextRenderable(renderer, { id: "inbox", width: "100%", height: "100%", wrapMode: "none", bg: background })
  const field = new TextareaRenderable(renderer, {
    id: "draft", position: "absolute", zIndex: 1, visible: false, wrapMode: "word",
    placeholder: "Write a message…", keyBindings: editingKeyBindings, ...fieldColors(mono),
  })
  renderer.root.add(pane)
  renderer.root.add(field)
  let base: Frame | undefined
  let controls: Controls | undefined
  let files: Panel | undefined
  let library: Panel | undefined
  let edit: PanelEdit | undefined
  let writing = true
  let names: { id: string; name: string }[] = []
  const displayNames = new Map<string, string>()
  const labelOf = (room: Room) => roomLabel(room, id => displayNames.get(id))
  let supportedOperations: Set<string> | undefined
  const unavailable = (id: string) => supportedOperations && !supportedOperations.has(id)
    ? "Restart DUCCS to load updated controls" : undefined
  let busy = false
  let notice = preferences?.warning ?? ""
  const life = new AbortController()
  const { signal } = life
  const config = () => preferences?.current ?? defaults
  const keys = () => shortcuts(config().leader)
  const size = () => dimensions(renderer.width, renderer.height, config())
  const composer = new Composer(client, field, draw)
  const menu = new CommandMenu(renderer, commands, draw, keys)
  const reader = new Reader(client, views, size(), frame => {
    const changed = frame.room?.id !== base?.room?.id
    // A roster or workspace can change without changing the room ID.
    const rebind = frame.room !== base?.room
    if (rebind && base?.room && !edit) composer.remember()
    base = frame
    if (rebind) {
      library = frame.room && libraryPanel(client, frame.room.id)
      files = frame.room && filesPanel(client, frame.room, library)
      composer.bind(frame.room, files)
      composer.names(names)
      if (!edit) composer.restore()
      if (changed) writing = true
    }
    draw()
  }, keys)

  function draw() {
    if (signal.aborted || !base) return
    const view = size()
    if (menu.open) {
      if (field.focused) field.blur()
      field.visible = false
      const area = { ...view, rail: 0, context: 0, columns: view.width - 4 }
      pane.content = screen(menu.frame(base, area), area, labelOf, mono)
      return
    }
    const { commandHint, inviteShortcut } = keys()
    const layout = fieldLayout(view)
    const chat = base.section === "Chat" && !!base.room && reader.logEpoch !== undefined
    const supported = view.width >= 32 && view.height >= 9
    const shown = supported && (!!edit || (chat && (!controls || view.width >= 100)))
    const typing = shown && (!!edit || (writing && !controls))
    const feedback = chat && shown && !controls && !edit ? chatFeedback(base, displayNames, inviteShortcut) : undefined
    if (feedback && !base.room?.duckIds.length && unavailable("room.roster.add")) {
      feedback.text = "No ducks · Restart DUCCS to enable invitations"
    }
    const available = view.lines - (shown ? layout.reserve : 0)
    const lines = Math.max(1, available - Number(!!feedback))
    const area = { ...view, lines }
    if (controls && view.context) {
      area.context = Math.floor((view.width - view.rail) * 0.45)
      area.columns = view.width - view.rail - area.context - 4
    }
    if (shown) {
      field.left = layout.left
      field.top = layout.top
      field.width = layout.width
      field.height = layout.height
    }
    field.visible = shown
    if (typing && !field.focused) field.focus()
    else if (!typing && field.focused) field.blur()
    let frame = controls?.frame(base, area) ?? { ...base }
    if (shown) {
      frame.input = edit ? { label: edit.label, action: "Apply ↵", focused: true } : composer.bar(typing, base.room ? labelOf(base.room) : "")
      if (edit) frame.hints = "Enter apply  Esc cancel"
      else if (typing) {
        frame.top = Math.max(0, frame.rows.length - lines)
        frame.focus = -1
        frame.hints = composer.replying ? `Esc return to room  ${commandHint}  @ duck  /files`
          : `${commandHint}  Esc navigate  @ duck  /files  Ctrl+j newline`
      } else if (!controls) {
        frame.top = Math.max(frame.top, frame.focus - lines + 1)
        frame.hints = `${commandHint}  i write  : commands  ? keys`
      }
    }
    if (feedback && available > 1) frame.feedback = feedback
    else if (feedback && !frame.notice) frame.notice = feedback.text
    if (notice || busy) frame.notice = busy ? "Working…" : notice
    else if (!feedback && !frame.notice && !controls && !edit) frame.notice = unavailable("room.roster.add") ?? ""
    pane.content = screen(frame, area, labelOf, mono)
  }

  const resize = () => reader.resize(size())
  function changed() {
    if (signal.aborted || edit || !field.focused) return
    composer.remember()
    draw()
  }
  field.onContentChange = changed
  field.onCursorChange = changed

  function closePanel() {
    controls?.close()
    controls = undefined
  }

  function editValue(value?: PanelEdit) {
    edit = value
    field.placeholder = edit ? "Enter a value…" : "Write a message…"
    if (edit) {
      field.setText(safeText(edit.value))
      field.gotoBufferEnd()
    } else composer.restore()
  }

  async function show(name: string, panel: Panel) {
    closePanel()
    if (panel === files || panel === library) composer.close()
    writing = false
    const current = controls = new Controls(name, panel)
    draw()
    await current.load()
    if (controls === current) draw()
  }

  function chat() {
    closePanel()
    writing = true
    if (base?.section !== "Chat") reader.section(false)
    draw()
  }

  function openFiles() {
    if (files) return show("Files", files)
  }

  function openPages() {
    closePanel()
    writing = false
    reader.section(true)
  }

  async function refreshDucks() {
    try {
      const { ducks } = await request(client, "duck.list", {}, signal)
      if (signal.aborted) return
      names = ducks
      displayNames.clear()
      for (const duck of names) displayNames.set(duck.id, duck.name)
      composer.names(names)
      draw()
    } catch { /* Room member IDs remain usable without display names. */ }
  }

  async function refreshRoom(updated?: Room) {
    closePanel()
    writing = true
    await Promise.all([refreshDucks(), updated ? reader.openRoom(updated) : reader.refresh()])
  }

  function commands(): WorkspaceCommand[] {
    const bindings = keys()
    const { shortcut } = bindings
    const room = base?.room
    const rooms = base?.rooms ?? []
    const undelivered = reader.conversation.findLast(message => message.author === YOU_AUTHOR && !message.threadRoot && message.deliveries?.length === 0)
    const needRoom = base?.room ? undefined : "Create a room first"
    const needAnother = rooms.length > 1 ? undefined : "No other rooms"
    const cycle = (step: number) => { closePanel(); return reader.changeRoom(step) }
    return [
      ...managementCommands(client, room, {
        show, refreshRoom, refreshDucks, unavailable, keys: bindings,
        preferences: preferences && (() => show("TUI preferences", preferencesPanel(preferences, resize))),
      }),
      { shortcut: shortcut("1"), title: "Chat", detail: "Return to the message box", run: () => {
        if (composer.replying) composer.replyTo()
        chat()
      } },
      { shortcut: shortcut("u"), title: "Reuse question", detail: "Load the last message that reached no ducks",
        disabled: !undelivered ? "No undelivered question" : composer.occupied || composer.replying ? "Keep your current draft" : undefined,
        run: () => { if (undelivered) { composer.reuse(undelivered); chat() } } },
      { shortcut: shortcut("t"), title: "Threads", detail: "Search messages and reply", disabled: needRoom,
        run: () => show("Threads", threadsPanel(() => reader.conversation, () => reader.loadEarlier(), () => reader.hasEarlier,
          thread => { composer.replyTo(thread); chat() })) },
      { shortcut: shortcut("e"), title: "Export", detail: "Save a chat message or published page",
        disabled: needRoom ?? unavailable("save.targets") ?? unavailable("save.run"),
        run: () => room && show("Export", exportPanel(client, room.id, reader)) },
      { shortcut: shortcut("2"), title: "Files", detail: "Manage workspaces and watches", disabled: needRoom, run: openFiles },
      { shortcut: shortcut("3"), title: "Pages", detail: "Browse published versions", disabled: needRoom, run: openPages },
      { shortcut: shortcut("l"), title: "File library", detail: "Preview, attach and detach shared files",
        disabled: needRoom ?? unavailable("library.list"),
        run: () => library && show("File library", library) },
      { shortcut: shortcut("["), title: "Previous room", detail: "Keep this draft", disabled: needAnother, run: () => cycle(-1) },
      { shortcut: shortcut("]"), title: "Next room", detail: "Keep this draft", disabled: needAnother, run: () => cycle(1) },
      { shortcut: shortcut("r"), title: "Refresh", detail: "Reload rooms and chat", run: refreshRoom },
      { shortcut: shortcut("h"), title: "Keyboard help", detail: "Reading and writing shortcuts", run: () => {
        closePanel()
        if (base?.section !== "Keyboard") return reader.key("?")
        draw()
      } },
      ...rooms.filter(room => room.id !== base?.room?.id).map(room => ({
        title: labelOf(room), detail: "Switch room", run: () => { closePanel(); return reader.openRoom(room) },
      })),
    ]
  }

  async function send() {
    if (reader.logEpoch === undefined) return
    const destination = composer.destination
    const sent = await composer.send(reader.logEpoch)
    if (sent === undefined || signal.aborted || destination !== composer.destination) return
    if (sent) {
      if (!edit) composer.restore()
      await reader.sync(true)
    } else notice = "Send unconfirmed · draft kept · Enter retries"
    draw()
  }

  async function apply(run: () => Promise<void>) {
    busy = true
    try {
      await run()
    } catch {
      notice = "Change unconfirmed · check the value or reload"
    } finally {
      busy = false
      draw()
    }
  }

  function keypress(key: KeyEvent) {
    const name = keyName(key)
    const take = (action: () => void | Promise<void>) => {
      key.preventDefault()
      notice = ""
      void Promise.resolve(action()).catch(() => { notice = "Unavailable · r refresh"; draw() })
    }
    if (name === "ctrl+c" || (!menu.open && !field.focused && name === "q")) return take(quit)
    if (busy) return key.preventDefault()
    if (edit) {
      const current = edit
      if (name === "escape") return take(() => { editValue(); draw() })
      if (name === "return") return take(() => apply(async () => {
        await current.submit(field.plainText)
        if (!signal.aborted) editValue()
      }))
      return
    }
    const action = menu.action(name, field.focused)
    if (action) return take(action)
    if (menu.open) return
    if (!field.focused && /^[1-4]$/.test(name)) {
      const section = commands().find(item => item.shortcut === keys().shortcut(name))
      if (section && !section.disabled) return take(section.run)
    }
    if (controls) {
      if (name === "escape" || name === "i") return take(chat)
      const current = controls
      if (current.move(name)) return take(draw)
      return take(() => apply(() => current.key(name, editValue)))
    }
    if (field.focused) {
      if (name === "ctrl+j" || (key.shift && name === "return")) return take(() => { field.newLine() })
      const action = composer.key(name)
      if (action === "files") return take(openFiles)
      if (action === "send") return take(send)
      if (action === "changed") return take(draw)
      if (name === "escape") return take(() => {
        if (composer.replying) { composer.replyTo(); return draw() }
        writing = false
        // Keep the latest exchange on screen when switching from writing to navigation.
        if (base && base.rows.length > size().lines - fieldLayout(size()).reserve) return reader.key("G")
        draw()
      })
      return
    }
    if (name === "i") return take(chat)
    return take(() => reader.key(name))
  }

  function paste(event: PasteEvent) {
    if (!field.focused && !menu.open) return
    event.preventDefault()
    if (busy) return
    const text = new TextDecoder().decode(event.bytes)
    if (menu.open) return menu.paste(text)
    field.insertText(safeText(text))
  }

  renderer.keyInput.on("keypress", keypress)
  renderer.keyInput.on("paste", paste)
  renderer.on("resize", resize)
  const timer = setInterval(() => {
    if (!controls && base?.section === "Chat" && (writing || base.activity?.length)) void reader.sync()
  }, 2000)
  return {
    ready: Promise.all([
      reader.refresh(), refreshDucks(),
      client.describe?.().then(entries => {
        if (signal.aborted) return
        supportedOperations = new Set(entries.map(entry => entry.id))
        draw()
      }).catch(() => { /* The core still checks every operation. */ }),
    ]).then(() => {}),
    dispose() {
      life.abort()
      clearInterval(timer)
      closePanel()
      composer.close()
      reader.close()
      renderer.keyInput.off("keypress", keypress)
      renderer.keyInput.off("paste", paste)
      renderer.off("resize", resize)
      menu.dispose()
      field.destroy()
      pane.destroy()
    },
  }
}

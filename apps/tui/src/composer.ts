import { applyChoice, composerKey, composerMenu, hasMessage, type MentionDuck } from "@duck/client/composer"
import { createMessageDrafts } from "@duck/client/drafts"
import type { ComposerRef, Message, Room } from "@duck/contracts"
import type { TextareaRenderable } from "@opentui/core"
import { safeText } from "./cells"
import type { Panel } from "./panel"
import { request, type Client } from "./request"
import type { InputBar } from "./screen"
import type { Thread } from "./threads"

/** How each kind of reference reads in the input's label. */
const refLabels: { [K in ComposerRef["kind"]]: (ref: Extract<ComposerRef, { kind: K }>) => string | undefined } = {
  file: ref => ref.id.split("/").pop(),
  duck: ref => `@${ref.id}`,
  picture: ref => ref.name,
}

function refLabel<K extends ComposerRef["kind"]>(ref: Extract<ComposerRef, { kind: K }>) {
  return refLabels[ref.kind as K](ref)
}

/** Native cursor offsets count cells. The shared client works in string indices. */
export class Composer {
  private readonly drafts = createMessageDrafts()
  private readonly cursors = new Map<string, number>()
  private room?: Room
  private members: MentionDuck[] = []
  private files?: Panel
  private listing?: AbortController
  private active = 0
  private dismissed = false
  private prefix = ""
  private sending = new Set<string>()
  private thread?: Thread

  get destination() { return JSON.stringify([this.room?.id, this.thread?.root]) }
  get replying() { return !!this.thread }

  get occupied() {
    const { text, refs } = this.editor().draftFor(this.thread?.root)
    return !!text || !!refs.length
  }

  /** Loading an old question is an edit. Its original receipt must never become a retry identity. */
  reuse(message: Message) {
    if (this.occupied || this.replying || this.room?.id !== message.roomId) return
    const text = message.parts.flatMap(part => part.type === "text" && "text" in part ? [part.text] : []).join("\n")
    const refs = message.refs?.filter(ref => ref.kind !== "surface")
    this.editor().updateDraft({ text: safeText(text), refs })
    this.cursors.delete(this.destination)
    this.restore()
  }

  replyTo(thread?: Thread) {
    this.remember()
    this.thread = thread
    this.restore()
  }

  constructor(
    private readonly client: Client,
    private readonly field: TextareaRenderable,
    private readonly repaint: () => void,
  ) {}

  private editor() {
    return this.drafts.inRoom(this.room?.id, async payload => ({
      ok: true, payload: await request(this.client, "message.post", payload),
    }))
  }

  bind(room: Room | undefined, files?: Panel) {
    this.listing?.abort()
    this.listing = undefined
    this.thread = undefined
    this.room = room
    this.files = files
    this.members = (room?.duckIds ?? []).map(id => ({ id, name: id, role: "" }))
    this.dismissed = false
    this.active = 0
  }

  names(ducks: { id: string; name: string }[]) {
    const names = new Map(ducks.map(d => [d.id, d.name]))
    this.members = this.members.map(d => ({ ...d, name: names.get(d.id) ?? d.id }))
  }

  restore() {
    const { text } = this.editor().draftFor(this.thread?.root)
    const cursor = this.cursors.get(this.destination)
    this.field.setText(text)
    if (cursor === undefined) this.field.gotoBufferEnd()
    else this.field.cursorOffset = cursor
  }

  remember() {
    if (!this.room) return
    this.editor().updateDraft({ text: this.field.plainText }, this.thread?.root)
    this.cursors.set(this.destination, this.field.cursorOffset)
  }

  private menu() {
    const before = this.field.getTextRange(0, this.field.cursorOffset)
    if (before !== this.prefix) {
      this.prefix = before
      this.active = 0
      this.dismissed = false
    }
    if (this.dismissed || this.field.hasSelection()) return
    const command = before.startsWith("/")
    const paths = command ? this.files?.paths?.() ?? [] : []
    const menu = composerMenu(this.field.plainText, before.length, this.members, paths)
    // Browsing adds candidates beyond the watched files. Reloading here would drop them.
    if (command && menu && !paths.length && this.files && !this.listing) {
      const controller = this.listing = new AbortController()
      void this.files.load(controller.signal).catch(() => {}).finally(() => {
        if (!controller.signal.aborted) this.repaint()
      })
    }
    if (menu && this.active >= menu.items.length) this.active = 0
    return menu
  }

  bar(focused: boolean, title: string): InputBar {
    const { refs } = this.editor().draftFor(this.thread?.root)
    const label = refs.map(ref => refLabel(ref)).join("  ")
    const menu = focused && this.menu()
    const items = menu ? menu.items.map(item => `${item.kind === "duck" ? "@" : ""}${item.label}  ${item.desc}`) : []
    if (menu && !items.length && this.prefix.startsWith("/")) items.push("No file selected · Enter to browse Files")
    return {
      label: this.thread ? `Reply · ${this.thread.label}  ${label}` : `Message ${title}  ${label}`,
      action: this.sending.has(this.destination) ? "Sending…" : focused ? "Send ↵" : "i Write",
      focused,
      suggestions: items.length ? { items, active: this.active } : undefined,
    }
  }

  key(name: string) {
    this.remember()
    const menu = this.menu()
    const editor = this.editor()
    const { refs } = editor.draftFor(this.thread?.root)
    if (name === "ctrl+u" && refs.length) {
      editor.updateDraft({ refs: refs.slice(0, -1) }, this.thread?.root)
      return "changed"
    }
    const key = ({ up: "ArrowUp", down: "ArrowDown", return: "Enter", escape: "Escape" } as Record<string, string>)[name]
    // Never post a file search while the file list is loading or has no match.
    if (key === "Enter" && menu && !menu.items.length && this.prefix.startsWith("/")) return "files"
    const action = composerKey(key, false, this.active, menu?.items.length ?? 0)
    if (!action || action === "send") return action
    if (typeof action === "object") this.active = action.move
    if (action === "dismiss") this.dismissed = true
    if (action === "pick" && menu && menu.items[this.active]) {
      const choice = applyChoice(this.field.plainText, refs, menu, menu.items[this.active])
      const text = safeText(choice.text)
      editor.updateDraft({ ...choice, text }, this.thread?.root)
      this.field.setText(text)
      const before = text.slice(0, choice.caret)
      this.field.cursorOffset = Bun.stringWidth(before.replaceAll("\n", " "))
      this.remember()
      this.dismissed = true
      if (choice.openFiles) return "files"
    }
    return "changed"
  }

  async send(epoch: number) {
    const key = this.destination
    const root = this.thread?.root
    if (!this.room || this.sending.has(key)) return
    const editor = this.editor()
    this.remember()
    const { text, refs } = editor.draftFor(root)
    if (!hasMessage(text, refs)) return
    this.sending.add(key)
    this.repaint()
    try {
      const result = await editor.post(epoch, root)
      if (result?.ok) {
        if (!editor.draftFor(root).text) this.cursors.delete(key)
        return true
      }
      return false
    } catch {
      return false
    } finally {
      this.sending.delete(key)
    }
  }

  close() { this.listing?.abort() }
}

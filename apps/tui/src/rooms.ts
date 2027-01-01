import {
  DEFAULT_CHANNEL_CERTAINTY, MAX_PARALLEL_TURNS_PER_ROOM, ModelRefSchema, parallelLimitOf,
  RoomSettingsUpdateSchema, roomKindOf, roomLabel, roomPhrase,
  type ChannelAgent, type CommandReplies, type ModelRef, type Room, type RoomKind, type RoomSettings,
} from "@duck/contracts"
import { confirm as confirmation, field, link, modelName, type Panel, type PanelEdit, type PanelRow } from "./panel"
import { request, type Client } from "./request"

/** Roster actions take effect individually. Settings stay local until explicitly saved. */
export function roomPanel(client: Client, room: Room, changed: (room?: Room) => Promise<void>): Panel {
  const roomId = room.id
  let signal: AbortSignal
  let ducks: CommandReplies["duck.list"]["ducks"] = []
  let models: ModelRef[] = []
  let draft: Partial<RoomSettings> = {}
  let notice = ""
  let picker: "model" | "thinking" | undefined
  let submitted = false

  async function current(lifetime: AbortSignal) {
    const { rooms } = await request(client, "room.list", {}, lifetime)
    const latest = rooms.find(candidate => candidate.id === roomId)
    if (!latest) throw new Error("Room unavailable")
    return latest
  }

  async function load(lifetime: AbortSignal) {
    const [latest, library] = await Promise.all([
      current(lifetime), request(client, "duck.list", {}, lifetime),
    ])
    lifetime.throwIfAborted()
    signal = lifetime
    room = latest
    ducks = library.ducks
    models = []
    draft = {}
    submitted = false
    notice = ""
    picker = undefined
  }

  const dirty = () => Object.keys(draft).length > 0

  // A lost reply may still mean the change succeeded. Require a fresh roster before another submit.
  async function commit(write: () => Promise<Room | undefined>, saving = false) {
    if (submitted || signal.aborted) return
    if (dirty() && !saving) {
      notice = "Unsaved settings · s save   r discard"
      return
    }
    submitted = true
    const lifetime = signal
    try {
      const updated = await write()
      if (!lifetime.aborted) await changed(updated)
    } catch {
      if (!lifetime.aborted) notice = "Change unconfirmed · r reload"
    }
  }

  function confirm(word: string, target: string, write: () => Promise<Room | undefined>): PanelEdit {
    return confirmation(word, target, () => commit(write), () => { notice = "Confirmation cancelled" })
  }

  async function refreshAfter(name: "room.read" | "room.clear") {
    const lifetime = signal
    await request(client, name, { roomId }, lifetime)
    return current(lifetime)
  }

  function save() {
    if (dirty()) return commit(() => request(client, "room.settings.set", { roomId, settings: draft }, signal), true)
  }

  function edit(settings: Partial<RoomSettings>) {
    const valid = RoomSettingsUpdateSchema.safeParse({ roomId, settings })
    if (!valid.success) { notice = "Invalid value · setting unchanged"; return }
    draft = { ...draft, ...valid.data.settings }
    notice = ""
    picker = undefined
  }

  function settingsRows(): PanelRow[] {
    const description = draft.description ?? room.description ?? ""
    const parallel = draft.parallelLimit ?? parallelLimitOf(room)
    const agent = draft.agent ?? room.agent ?? { enabled: false, rules: [], certainty: DEFAULT_CHANNEL_CERTAINTY }
    const update = (patch: Partial<ChannelAgent>) => edit({ agent: { ...agent, ...patch } })
    const { model, rules } = agent
    const rows: PanelRow[] = [
      { text: "Room settings", tone: "heading" },
      field("Description", description, text => edit({ description: text.trim() })),
      { text: `Parallel turns  ${parallel}`, edit: {
        label: `Parallel turns · 1–${MAX_PARALLEL_TURNS_PER_ROOM}`, value: String(parallel),
        submit: text => edit({ parallelLimit: Number(text) }),
      } },
      { text: `Channel agent  [${agent.enabled ? "x" : " "}]`, select: () => update({ enabled: !agent.enabled }) },
      { text: agent.enabled ? "Routes messages to the right ducks." : "Off · all members see unaddressed messages.", tone: "subtle" },
      { text: `Certainty  ${agent.certainty}`, edit: {
        label: "Certainty · 0–1", value: String(agent.certainty),
        submit: text => update({ certainty: text.trim() ? Number(text) : NaN }),
      } },
      { text: `Agent model  ${modelName(model)}  ${picker === "model" ? "▾" : "▸"}`,
        async select() {
          if (picker === "model") { picker = undefined; return }
          models = (await request(client, "settings.public", {}, signal)).models
          picker = "model"
        } },
    ]
    if (picker === "model") {
      for (const choice of [undefined, ...models]) {
        rows.push({ text: `  ${modelName(choice)}`, select: () => update({ model: choice && { ...model, ...choice } }) })
      }
    }
    if (model) {
      rows.push({ text: `Thinking  ${model.thinking ?? "Default"}  ${picker === "thinking" ? "▾" : "▸"}`,
        select() { picker = picker === "thinking" ? undefined : "thinking" } })
      if (picker === "thinking") {
        for (const thinking of [undefined, ...ModelRefSchema.shape.thinking.unwrap().options]) {
          rows.push({ text: `  ${thinking ?? "Default"}`, select: () => update({ model: { ...model, thinking } }) })
        }
      }
    }
    rules.forEach((rule, index) => rows.push({ text: `Rule ${index + 1}  ${rule}`, edit: {
      label: `Rule ${index + 1} · leave blank to remove`, value: rule,
      submit(text) {
        const next = [...rules]
        if (text.trim()) next[index] = text
        else next.splice(index, 1)
        update({ rules: next })
      },
    } }))
    rows.push({ text: "+ Add routing rule", tone: "link", edit: {
      label: "New routing rule", value: "", submit(text) { if (text.trim()) update({ rules: [...rules, text] }) },
    } })
    rows.push({ text: dirty() ? "Save room settings · s" : "No unsaved settings", tone: dirty() ? "link" : "subtle", select: save })
    return rows
  }

  const nameOf = (duckId: string) => ducks.find(duck => duck.id === duckId)?.name

  function channelRows(): PanelRow[] {
    const members = new Set(room.duckIds)
    const rows: PanelRow[] = []
    for (const { name, id: duckId } of ducks) {
      if (members.has(duckId)) continue
      rows.push(link(`+ Invite ${name}  ·  ${duckId}`,
        () => commit(() => request(client, "room.roster.add", { roomId, duckId }, signal))))
    }
    if (!rows.length) rows.push({ text: ducks.length ? "All ducks invited" : "No ducks available to invite", tone: "subtle" })
    rows.push({ text: `Members · ${members.size}`, tone: "heading" })
    for (const duckId of members) {
      const name = nameOf(duckId)
      const label = name ? `${name}  ·  ${duckId}` : duckId
      rows.push({ text: `${label}  ·  Remove…`, edit: confirm("REMOVE", label,
        () => request(client, "room.roster.remove", { roomId, duckId }, signal)) })
    }
    if (members.size) rows.push({ text: "Removing a duck stops its turn and revokes its access here.", tone: "subtle" })
    return rows.concat(settingsRows())
  }

  function manageRows(): PanelRow[] {
    const label = roomPhrase(roomKindOf(room), roomLabel(room, nameOf))
    return [
      { text: `Manage ${label}`, tone: "heading" },
      { text: "Mark as read", select: () => commit(() => refreshAfter("room.read")) },
      { text: "Clear history…  Erase messages and reset conversations.", tone: "warning",
        edit: confirm("CLEAR", label, () => refreshAfter("room.clear")) },
      { text: "Delete room…  Permanently remove this room. Keep files.", tone: "warning",
        edit: confirm("DELETE", label, async () => {
          await request(client, "room.delete", { roomId }, signal)
          return undefined
        }) },
    ]
  }

  // A direct message has one fixed duck and no channel settings, so only the shared rows remain.
  const kinds: Record<RoomKind, { rows(): PanelRow[]; hint: string }> = {
    channel: { rows: () => [...channelRows(), ...manageRows()], hint: "Enter invite or edit   Esc chat" },
    direct: { rows: manageRows, hint: "Enter choose   Esc chat" },
  }

  function rows(): PanelRow[] {
    if (submitted) return [{ text: notice || "Updating room…", tone: notice ? "warning" : "subtle" }]
    return kinds[roomKindOf(room)].rows()
  }

  return {
    load, rows,
    key(key) { if (key === "s") return save() },
    hints: () => notice || (dirty() ? "Unsaved settings · s save   r discard" : kinds[roomKindOf(room)].hint),
  }
}

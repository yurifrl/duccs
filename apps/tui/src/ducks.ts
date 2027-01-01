import { isDeepStrictEqual } from "node:util"
import {
  DuckInstallSpecSchema, duckForImport, grantChanges, publicRoutine, readDuckDefinition,
  type CommandReplies, type DuckSpec, type ModelRef, type Room, type Routine,
} from "@duck/contracts"
import { limits, profile, routineFields } from "./ducks/fields"
import { grantEditor } from "./ducks/grants"
import { adjust } from "./settings"
import { promptRows, replayRows } from "./ducks/workshop"
import { confirm as confirmation, field, link, modelName, type Action, type Panel, type PanelRow } from "./panel"
import { request, type Client } from "./request"

type Saved = NonNullable<CommandReplies["duck.get"]>
type Page = { rows: Panel["rows"]; save?: Action; dirty?: () => boolean }

// A portable copy cannot recreate private grants, plugin triggers or code drivers.
function personal(spec: DuckSpec): DuckSpec {
  const routines = spec.routines.filter(publicRoutine)
  return duckForImport({ ...spec, driver: undefined, capabilities: [], tabs: { names: {} }, routines })
}

export function ducksPanel(
  client: Client, changed: () => Promise<void>, openRoom: (room: Room) => Promise<void>, roomId?: string,
): Panel {
  let signal: AbortSignal
  let roster: CommandReplies["duck.list"]["ducks"] = []
  const pages: Page[] = []
  let notice = ""
  let busy = false
  const page = () => pages.at(-1)

  function open(rows: Page["rows"], save?: Action, dirty?: Page["dirty"]) {
    notice = ""
    pages.push({ rows, save, dirty })
  }

  function close(message = "") {
    notice = message
    pages.pop()
  }

  function confirm(label: string, action: Action) {
    open(() => [
      { text: label, tone: "warning" },
      { text: "Confirm · type yes", tone: "link", edit: confirmation("yes", label, () => { close(); return action() }, () => close("Cancelled")) },
      link("Cancel", () => close()),
    ])
  }

  function back() {
    if (page()?.dirty?.()) confirm("Discard unsaved changes", () => close())
    else close()
  }

  async function load(lifetime: AbortSignal) {
    const list = await request(client, "duck.list", {}, lifetime)
    signal = lifetime
    roster = list.ducks
    pages.length = 0
    notice = ""
  }

  async function inspect(duckId: string) {
    const saved = await request(client, "duck.get", { duckId }, signal)
    if (saved && saved.spec.id === duckId) edit(saved)
    else notice = "Duck unavailable · r reload"
  }

  async function message(duckId: string) {
    let room: Room
    try {
      room = await request(client, "room.direct.open", { duckId }, signal)
    } catch { notice = "Direct message unavailable · r reload"; return }
    await openRoom(room)
  }

  function library(): PanelRow[] {
    return [
      field("+ New duck · enter ID", "", text => {
        const id = text.trim()
        try {
          edit({ spec: duckForImport({ id, name: id, instructions: "" }), version: 0 })
        } catch { notice = "Choose a valid duck ID" }
      }),
      field("+ Import personal copy · paste JSON or YAML", "", text => {
        try {
          const { spec } = readDuckDefinition(Bun.YAML.parse(text), crypto.randomUUID())
          edit({ spec: personal(spec), version: 0 })
        } catch { notice = "Invalid duck definition · check the ID, name and instructions" }
      }),
      { text: `Ducks · ${roster.length}`, tone: "heading" },
      ...roster.map(({ id, name }) => link(`${name} · ${id}`, () => inspect(id))),
    ]
  }

  // Both writes invalidate the old editor immediately. A failed refresh cannot retry a confirmed write.
  async function commit(duckId: string, write: () => Promise<unknown>) {
    if (busy) return
    busy = true
    try {
      await write()
      if (signal.aborted) return
      pages.length = 0
      const refreshed = await Promise.allSettled([inspect(duckId), changed(), request(client, "duck.list", {}, signal)])
      if (signal.aborted) return
      if (refreshed[2].status === "fulfilled") roster = refreshed[2].value.ducks
      notice = page() && refreshed.every(result => result.status === "fulfilled") ? "Duck saved" : "Saved · r reload for current values"
    } catch { notice = "Save unconfirmed · check changes or r reload" }
    finally { busy = false }
  }

  function edit(saved: Saved) {
    const { version } = saved
    const spec = structuredClone(saved.spec)
    let grants: ReturnType<typeof grantEditor> | undefined
    async function capabilities() {
      grants ??= grantEditor(spec, await request(client, "settings.public", {}, signal), () => { notice = "Enter a finite number" })
      open(grants.rows)
    }
    const dirty = () => !version || !isDeepStrictEqual(spec, saved.spec)
    const duplicate = () => !version && roster.some(duck => duck.id === spec.id)
    const save = () => {
      if (spec.bundled || !dirty()) return
      const parsed = DuckInstallSpecSchema.safeParse(spec)
      if (!parsed.success || !spec.name.trim() || duplicate()) {
        notice = duplicate() ? "ID in use · choose a new ID" : "Check " + (parsed.error?.issues[0]?.path.join(".") || "name")
        return
      }
      const invalid = grants?.invalidGrant()
      if (invalid) { notice = `Check ${invalid} in Capabilities`; return }
      const duckId = spec.id
      const changes = grantChanges(saved.spec.capabilities, spec.capabilities)
      const write = () => commit(duckId, () => request(client, "duck.save", {
        duckId, spec: parsed.data, expectedVersion: version, ...(changes.length ? { grantChanges: changes } : {}),
      }, signal))
      if (!changes.length) return write()
      const active = new Set(spec.capabilities.map(grant => grant.id))
      const summary = changes.map(id => `${active.has(id) ? "grant" : "revoke"} ${id}`).join(", ")
      confirm(`Save ${duckId} · ${summary}`, write)
    }
    open(() => {
      const rows: PanelRow[] = [{ text: `${spec.name} · ${version ? "v" + version : "new draft"} · ${spec.bundled ? "bundled · read-only" : spec.origin}`, tone: "heading" }]
      if (version) {
        rows.push({ text: `ID  ${spec.id}`, tone: "subtle" })
        // Opening the chat closes this panel, and an unsaved draft with it.
        rows.push(link("Message this duck", () => dirty()
          ? confirm("Discard unsaved changes", () => message(spec.id)) : message(spec.id)))
      } else {
        rows.push(field("ID", spec.id, text => { spec.id = text.trim() }))
        rows.push({ text: "Personal copies exclude grants, code drivers and private triggers.", tone: "subtle" })
        if (duplicate()) rows.push({ text: "ID in use · choose a new ID", tone: "warning" })
      }
      rows.push(...profile(spec, () => models(spec)))
      rows.push({ text: `Capabilities  ${spec.capabilities.map(grant => grant.id).join(", ") || "none"}`,
        select: spec.bundled ? undefined : capabilities })
      rows.push({ text: `Skills  ${spec.skills.join(", ") || "none"}`, select: spec.bundled ? undefined : () => skills(spec) })
      rows.push(field("File patterns", spec.caresAbout.join("\n"), spec.bundled ? undefined : value => {
        spec.caresAbout = value.split("\n").map(pattern => pattern.trim()).filter(Boolean)
      }))
      rows.push(link("Limits", () => open(() => limits(spec, () => { notice = "Check the numeric limit" }))))
      rows.push(link(`Routines · ${spec.routines.length}`, () => routines(spec, dirty)))
      if (version) {
        rows.push(link("Memories", () => memories(spec.id)), link("Version history", () => history(saved, dirty())))
        rows.push(link("Preview saved prompt", async () => {
          const prompt = await promptRows(client, spec.id, roomId, signal)
          open(() => prompt)
        }))
        if (roomId) rows.push(link("Replay a recorded change · saved duck", () => changes(spec.id, roomId)))
        rows.push(link("Make a personal copy", () => edit({ spec: personal(spec), version: 0 })))
      }
      rows.push(link("Export personal copy · JSON", () => open(() => [
        { text: "Copy the JSON below · excludes grants, drivers, private triggers and memories", tone: "subtle" },
        { text: JSON.stringify(personal(spec)), tone: "code" },
      ])))
      return rows
    }, spec.bundled ? undefined : save, dirty)
  }

  async function models(spec: DuckSpec) {
    const { models } = await request(client, "settings.public", {}, signal)
    function choose(model?: ModelRef) {
      spec.model = model && { thinking: spec.model?.thinking, ...model }
      close()
    }
    open(() => [link("Use app default", () => choose()), ...models.map(model => link(modelName(model), () => choose(model)))])
  }

  async function skills(spec: DuckSpec) {
    const { skills } = await request(client, "skill.list", {}, signal)
    const names = new Set([...spec.skills, ...skills.map(skill => skill.name)])
    open(() => [
      { text: names.size ? "Installed skills" : "No installed skills", tone: "heading" },
      ...Array.from(names, name => link(`[${spec.skills.includes(name) ? "x" : " "}] ${name}`, () => {
        spec.skills = spec.skills.includes(name) ? spec.skills.filter(item => item !== name) : [...spec.skills, name]
      })),
    ])
  }

  function routines(spec: DuckSpec, dirty: () => boolean) {
    function inspectRoutine(routine: Routine) {
      open(() => {
        const rows = routineFields(routine, !!spec.bundled)
        if (!spec.bundled) rows.push(link("Remove routine from draft", () => {
          spec.routines = spec.routines.filter(item => item !== routine)
          close()
        }))
        if (roomId && !dirty()) rows.push(link("Run in current room", () => confirm(`Run ${routine.name} and post in ${roomId}`, async () => {
          await request(client, "routine.run", { roomId, duckId: spec.id, routineId: routine.id }, signal)
          notice = "Routine run completed"
          await changed()
        })))
        return rows
      })
    }
    open(() => {
      const rows = spec.routines.map(item => link(`${item.name} · ${item.on.kind}`, () => inspectRoutine(item)))
      if (!spec.bundled) rows.unshift(field("+ Add routine · name", "", text => {
        if (!text.trim()) return
        const routine: Routine = { id: crypto.randomUUID(), name: text.trim(), instruction: "", on: { kind: "message" } }
        spec.routines.push(routine)
        inspectRoutine(routine)
      }))
      return rows.length ? rows : [{ text: "No routines" }]
    })
  }

  async function history({ spec, version: current }: Saved, unsaved: boolean) {
    const duckId = spec.id
    const { versions } = await request(client, "duck.versions", { duckId }, signal)
    open(() => [
      { text: `Version history · ${spec.name}`, tone: "heading" },
      ...(unsaved ? [{ text: "Save or discard your draft before restoring a version" }] : []),
      ...versions.map((version): PanelRow => {
        if (current === version) return { text: `v${version} · current` }
        if (spec.bundled || unsaved || version > current) return { text: `v${version}` }
        return link(`Restore v${version}`, () => confirm(`Restore ${spec.name} v${version} over v${current}`, () =>
          commit(duckId, () => request(client, "duck.rollback", { duckId, version, expectedVersion: current }, signal))))
      }).reverse(),
    ])
  }

  async function memories(duckId: string) {
    const saved = await request(client, "duck.memory.get", { duckId }, signal)
    if (saved.duckId !== duckId) return
    const entries = structuredClone(saved.entries)
    const dirty = () => !isDeepStrictEqual(entries, saved.entries)
    open(() => {
      const rows = [field("+ Add memory", "", text => {
        if (text.trim()) entries.push({ id: crypto.randomUUID(), at: Date.now(), source: "manual", text: text.trim() })
      })]
      entries.forEach((entry, index) => {
        rows.push(field(`Memory ${index + 1} · ${entry.source}`, entry.text, text => {
          if (text.trim()) entries[index] = { ...entry, text: text.trim(), at: Date.now(), source: "manual" }
        }))
        rows.push(link(`Remove memory ${index + 1}`, () => { entries.splice(index, 1) }))
      })
      return rows
    }, async () => {
      if (!dirty() || busy) return
      busy = true
      try {
        await request(client, "duck.memory.set", { duckId, entries, expectedVersion: saved.version }, signal)
        close("Memories saved")
      } catch { notice = "Memory save unconfirmed · reopen to refresh" }
      finally { busy = false }
    }, dirty)
  }

  async function changes(duckId: string, roomId: string) {
    const { changes } = await request(client, "replay.list", { roomId }, signal)
    const items = changes.filter(change => change.roomId === roomId)
    open(() => [
      { text: items.length ? "Recorded changes · isolated replay" : "No recorded changes", tone: "heading" },
      ...items.map(({ id, path, at }) => link(`${path} · ${new Date(at).toLocaleString()}`, () =>
        confirm(`Replay ${path} with ${duckId} · may incur model costs`, async () => {
          const result = await replayRows(client, duckId, roomId, id, signal)
          open(() => result)
        }))),
    ])
  }

  function rows() {
    const current = page()
    const items = current ? [link("[b] Back", back), ...current.rows()] : library()
    if (current?.save) items.push(link(current.dirty?.() ? "[s] Save · unsaved changes" : "[s] Save · no changes", current.save))
    return items
  }

  return {
    load, rows, pageKey: () => String(pages.length),
    hints: () => notice || (page() ? `Enter choose   b back${page()?.save ? "   s save" : ""}` : "Enter open or create a duck"),
    key(key, index) {
      notice = ""
      if (key === "left" || key === "right") adjust(rows()[index], key)
      if (key === "s") return page()?.save?.()
      if (key === "b" && page()) back()
    },
  }
}

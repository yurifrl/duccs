import {
  readRoomLayout, type ReplyError, type Room, type RoomKind, roomKindOf, type RoomLayout, RoomLayoutSchema,
} from "@duck/contracts"
import { useEffect, useReducer, useRef } from "react"

import type { Core } from "./connection/use-core"

export type PanelGroup = RoomLayout["groups"][number]
export type DockEdge = PanelGroup["edge"]

const DEFAULT_LAYOUTS: Record<RoomKind, RoomLayout> = {
  channel: {
    schema: 1,
    groups: [
      { id: "main", edge: "center", order: 0, size: 0.68, panels: ["files", "pages"], active: "files" },
      { id: "chat", edge: "right", order: 0, size: 0.32, panels: ["chat"], active: "chat" },
    ],
    activeGroup: "main",
    collapsed: [],
  },
  // The chat is what a direct message is for; the duck's pages open beside it when asked for.
  direct: {
    schema: 1,
    groups: [
      { id: "main", edge: "center", order: 0, size: 0.5, panels: ["chat"], active: "chat" },
      { id: "pages", edge: "right", order: 0, size: 0.5, panels: ["pages"], active: "pages" },
    ],
    activeGroup: "main",
    collapsed: ["pages"],
  },
}

/** The arrangement a room of this kind has until the person makes their own; a copy, free to change. */
export function defaultLayout(kind: RoomKind): RoomLayout {
  return structuredClone(DEFAULT_LAYOUTS[kind])
}

export function collapsePanel(layout: RoomLayout, key: string, collapsed: boolean): RoomLayout {
  const keys = new Set(layout.collapsed)
  if (collapsed) keys.add(key)
  else keys.delete(key)
  return { ...layout, collapsed: [...keys] }
}

/** Only project the panels available in this window. A missing plugin keeps its saved position. */
export function visibleLayout(
  layout: RoomLayout,
  keys: readonly string[],
  active: string,
  narrow: boolean,
  tabOrder: readonly string[] = [],
) {
  const remaining = new Set(keys.filter((key) => !layout.collapsed.includes(key)))
  const missing: string[] = []
  const groups: PanelGroup[] = []
  for (const group of layout.groups) {
    const panels = group.panels.filter((key) => {
      if (!keys.includes(key)) missing.push(key)
      return remaining.delete(key)
    })
    if (!panels.length) continue
    groups.push({ ...group, panels, active: panels.includes(group.active) ? group.active : panels[0]! })
  }
  // A new contribution joins the tool tabs under the editor. Explicit placements always win.
  const tools = [...remaining].filter((key) => !["chat", "files", "pages"].includes(key))
  if (tools.length) {
    for (const key of tools) remaining.delete(key)
    const bottom = groups.find((group) => group.edge === "bottom" && !group.panels.includes("chat"))
    if (bottom) bottom.panels.push(...tools)
    else {
      let id = "tools"
      while (layout.groups.some((group) => group.id === id)) id += "-tools"
      groups.push({ id, edge: "bottom", panels: tools, active: tools[0]!, order: 0, size: 0.3 })
    }
  }
  let center = groups.find((group) => group.edge === "center")
  if (!center && (remaining.size || !groups.length)) {
    const panels = remaining.size ? [...remaining] : [keys.includes("chat") ? "chat" : keys[0]!]
    center = { id: "main", edge: "center", order: 0, size: 1, panels, active: panels[0]! }
    while (groups.some(({ id }) => id === center?.id)) center.id += "-main"
    groups.unshift(center)
  } else if (center) center.panels.push(...remaining)
  const selected = groups.find((group) => group.panels.includes(active))
    ?? groups.find((group) => group.id === layout.activeGroup) ?? groups[0]!
  if (selected.panels.includes(active)) selected.active = active
  if (narrow) {
    // This one tab strip is a window projection. It never replaces the user's split groups.
    const visible = new Set(groups.flatMap((group) => group.panels))
    const panels = [...tabOrder.filter((key) => visible.delete(key)), ...visible]
    return { groups: [{ ...selected, id: "compact", order: 0, panels, edge: "center" as const, size: 1 }], missing }
  }
  const rank = { center: 0, left: 1, right: 1, bottom: 2 }
  groups.sort((a, b) => rank[a.edge] - rank[b.edge] || a.order - b.order)
  return { groups, missing }
}

/** Keep hidden and unavailable keys in their original group when applying a drag or resize. */
export function mergeLayout(layout: RoomLayout, groups: PanelGroup[], active: string): RoomLayout {
  const next = structuredClone(groups)
  const seen = new Set(next.flatMap((group) => group.panels))
  for (const original of layout.groups) {
    const missing = original.panels.filter((key) => !seen.has(key))
    if (!missing.length) continue
    const host = next.find((group) => group.id === original.id)
    if (!host) {
      const selected = missing.includes(original.active) ? original.active : missing[0]!
      next.push({ ...original, panels: missing, active: selected })
    } else {
      for (const key of missing) host.panels.splice(original.panels.indexOf(key), 0, key)
    }
  }
  return RoomLayoutSchema.parse({
    ...layout,
    groups: next,
    activeGroup: next.find((group) => group.panels.includes(active))?.id ?? next[0]?.id,
  })
}

export function positionPanel(groups: PanelGroup[], key: string, edge: DockEdge): PanelGroup[] {
  const next = groups.flatMap((group) => {
    const panels = group.panels.filter((panel) => panel !== key)
    if (!panels.length) return []
    return [{ ...group, panels, active: group.active === key ? panels[0]! : group.active }]
  })
  const host = next.find((group) => group.edge === edge)
  if (host) {
    host.panels.push(key)
    host.active = key
  } else {
    next.push({ id: crypto.randomUUID(), panels: [key], active: key, edge, order: 0, size: 0.32 })
  }
  return next
}

interface LayoutDraft {
  layout: RoomLayout
  revision: number | null
  saving: boolean
  error?: ReplyError
}

/** Serialize this window's saves per room. Other rooms continue independently. */
export function useRoomLayout(room: Room | undefined, request: Core["request"], narrow: boolean) {
  const compact = useRef(new Map<string, RoomLayout>())
  useEffect(() => { if (!narrow) compact.current.clear() }, [narrow])
  const drafts = useRef(new Map<string, LayoutDraft>())
  const [, render] = useReducer((version: number) => version + 1, 0)
  const saved = room && readRoomLayout(room)
  const preset = defaultLayout(roomKindOf(room))
  const revision = saved === null ? null : saved?.revision ?? 0
  const stored = saved ? RoomLayoutSchema.parse({
    schema: saved.schema, groups: saved.groups, collapsed: saved.collapsed, activeGroup: saved.activeGroup,
  }) : preset
  const held = room && drafts.current.get(room.id)
  const current = held && (held.saving || held.error || held.revision === null ||
    (revision !== null && held.revision > revision)) ? held : undefined
  const layout = (narrow && room ? compact.current.get(room.id) : undefined) ?? current?.layout ?? stored

  const save = (next: RoomLayout, replace = false) => {
    if (!room) return
    const roomId = room.id
    if (narrow) {
      compact.current.set(roomId, RoomLayoutSchema.parse(next))
      render()
      return
    }
    const active = drafts.current.get(roomId)
    const draft: LayoutDraft = active?.saving ? active : current ?? { layout: next, revision, saving: false }
    draft.layout = RoomLayoutSchema.parse(next)
    if (replace) {
      draft.revision = revision
      draft.error = undefined
    }
    drafts.current.set(roomId, draft)
    render()
    if (draft.saving || draft.error || (draft.revision === null && !replace)) return
    draft.saving = true
    void (async () => {
      // A drag may end while the previous resize is being confirmed. Send only the latest arrangement next.
      while (true) {
        const submitted = draft.layout
        const result = await request("room.layout.set", { roomId, layout: submitted, expectedRevision: draft.revision })
        if (!result.ok) {
          draft.error = result.error
          break
        }
        draft.revision = result.payload.revision
        if (submitted === draft.layout) break
      }
      draft.saving = false
      render()
    })()
  }

  return {
    layout,
    stored,
    customized: saved !== undefined || current !== undefined,
    unreadable: saved === null,
    error: current?.error,
    save,
    reset: () => save(preset, true),
    discard() {
      if (room && !current?.saving) drafts.current.delete(room.id)
      render()
    },
  }
}

export type LayoutControl = ReturnType<typeof useRoomLayout>

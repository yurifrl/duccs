import { restorePanelFocus } from "@duck/ui"
import { createDockview, type DockviewApi } from "dockview-core/dist/dockview-core.js"

import type { DockEdge, PanelGroup } from "./dock-layout"

// Dockview uses "below" when creating a group and "bottom" for drag events.
const directionFor = { center: "right", left: "left", right: "right", bottom: "below" } as const satisfies Record<DockEdge, string>

interface PanelHost {
  title: string
  element: HTMLElement
}

/** Dockview's grid is a runtime projection. Only the room's portable group data is stored. */
function arrangement(api: DockviewApi, previous: PanelGroup[]): PanelGroup[] {
  const groups = api.groups.filter((group) => group.panels.length)
  const center = groups.find((group) => previous.some((item) => item.id === group.id && item.edge === "center"))
    ?? api.getPanel("files")?.group ?? groups[0]
  const middle = center?.element.getBoundingClientRect()
  const counts = new Map<DockEdge, number>()
  return groups.map((group) => {
    const rect = group.element.getBoundingClientRect()
    const saved = previous.find((item) => item.id === group.id)
    let edge: DockEdge = saved?.edge ?? "center"
    if (middle?.width && rect.width) {
      if (group === center) edge = "center"
      else if (rect.top >= middle.bottom - 1) edge = "bottom"
      else if (rect.left >= middle.right - 1) edge = "right"
      else if (rect.right <= middle.left + 1) edge = "left"
    }
    const order = counts.get(edge) ?? 0
    counts.set(edge, order + 1)
    const proportion = edge === "bottom" ? group.api.height / api.height : group.api.width / api.width
    const size = Number.isFinite(proportion) && proportion > 0 ? proportion : saved?.size ?? 0.32
    const panels = group.panels.map((panel) => panel.id)
    return { id: group.id, panels, active: group.activePanel?.id ?? panels[0]!, edge, order, size }
  })
}

/** Keep portal elements alive while Dockview replaces its own group and header elements. */
export function mountDock(
  container: HTMLElement,
  parked: HTMLElement,
  hosts: Map<string, PanelHost>,
  onActive: (key: string) => void,
  onChange: (groups: PanelGroup[], active: string) => void,
) {
  const api = createDockview(container, {
    disableFloatingGroups: true,
    defaultTabComponent: "dock-title",
    theme: { name: "Duccs", className: "room-dock", gap: 3 },
    createComponent({ id }) {
      return { element: hosts.get(id)!.element, init() {} }
    },
    createTabComponent() {
      const element = document.createElement("span")
      element.className = "dock-title"
      let stop: (() => void) | undefined
      return {
        element,
        init({ title, api }) {
          element.textContent = title
          const change = api.onDidTitleChange((next) => { element.textContent = next.title })
          stop = () => change.dispose()
        },
        dispose: () => stop?.(),
      }
    },
  })
  let groups: PanelGroup[] = []
  let shape = ""
  let syncing = false
  let disposed = false
  let frame = 0
  const save = () => {
    if (syncing || disposed) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (disposed) return
      const active = api.activePanel?.id
      if (active) onChange(arrangement(api, groups), active)
    })
  }
  const subscriptions = [
    api.onDidActivePanelChange(({ panel, origin }) => {
      if (!syncing && panel && origin === "user") onActive(panel.id)
    }),
    api.onDidMovePanel(save),
    api.onDidDrop(save),
    api.onWillDrop((event) => { if (event.position === "top") event.preventDefault() }),
  ]
  // Ignore host resizes. Only a deliberate sash drag changes the persisted proportions.
  function resizing(event: PointerEvent) {
    if (event.target instanceof Element && event.target.closest(".dv-sash")) {
      window.addEventListener("pointerup", save, { once: true })
    }
  }
  // The layout owns the lifetime of these panels. Dockview's default Delete shortcut
  // would remove a tab without leaving a collapsed panel for the user to restore.
  function keepPanel(event: KeyboardEvent) {
    if (event.key !== "Delete" && event.key !== "Backspace") return
    if (!(event.target instanceof Element) || !event.target.matches(".dv-tab")) return
    event.preventDefault()
    event.stopPropagation()
  }
  container.addEventListener("keydown", keepPanel, true)
  container.addEventListener("pointerdown", resizing, true)

  // Creating the overflow menu can narrow a tab strip after Dockview selects the tab.
  const strips = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const tab = target.querySelector<HTMLElement>(':scope > [role="tab"][aria-selected="true"]')
      tab?.scrollIntoView({ block: "nearest", inline: "nearest" })
    }
  })

  function sync(next: PanelGroup[], active: string, headerless?: string, maximized = false) {
    const nextShape = JSON.stringify(next.map(({ id, edge, size, panels, order }) =>
      [id, edge, size, panels, order]))
    const focused = document.activeElement
    const retained = focused instanceof HTMLElement && container.contains(focused)
    const changed = shape !== nextShape
    syncing = true
    try {
      groups = next
      if ((changed || !maximized) && api.hasMaximizedGroup()) api.exitMaximizedGroup()
      const previous = changed ? new Map(api.groups.map((group) => [group.id, group.activePanel?.id])) : undefined
      if (changed) {
        strips?.disconnect()
        api.clear()
      }
      // Folding the sidebar resizes the host without changing groups. Lay out before paint
      // so the first click reaches the control the user saw, ahead of Dockview's observer.
      const { clientWidth, clientHeight } = container
      if (clientWidth && clientHeight && (changed || api.width !== clientWidth || api.height !== clientHeight)) {
        api.layout(clientWidth, clientHeight)
      }
      if (previous) {
        for (const { element } of hosts.values()) parked.append(element)
        let primary: string | undefined
        for (const group of groups) {
          const current = previous.get(group.id)
          const visible = group.panels.includes(active) ? active
            : current && group.panels.includes(current) ? current : group.active
          const direction = directionFor[group.edge]
          const width = Math.round(clientWidth * group.size)
          const height = Math.round(clientHeight * group.size)
          const added = api.addGroup({
            id: group.id, direction,
            ...(primary && { referenceGroup: primary }),
            ...(group.edge === "bottom" && height ? { initialHeight: height } : width ? { initialWidth: width } : {}),
          })
          primary ??= added.id
          for (const key of group.panels) {
            const host = hosts.get(key)!
            api.addPanel({
              id: key,
              component: "room-panel",
              title: host.title,
              renderer: "always",
              inactive: key !== visible,
              position: { referenceGroup: added, direction: "within" },
            })
          }
          api.getPanel(visible)?.api.setActive()
        }
        for (const strip of container.querySelectorAll(".dv-tabs-container")) strips?.observe(strip)
        shape = nextShape
      }
      for (const [id, host] of hosts) {
        const panel = api.getPanel(id)
        if (panel && panel.title !== host.title) panel.api.setTitle(host.title)
      }
      const panel = api.getPanel(active)
      if (panel && api.activePanel !== panel) panel.api.setActive()
      if (maximized && panel && !api.hasMaximizedGroup()) api.maximizeGroup(panel)
      for (const group of api.groups) {
        const hidden = group.id === headerless || (maximized && group === panel?.group)
        if (group.header.hidden !== hidden) group.header.hidden = hidden
      }
    } finally {
      syncing = false
    }
    if (changed && retained && !parked.contains(focused)) restorePanelFocus(focused)
  }

  return {
    sync,
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      strips?.disconnect()
      container.removeEventListener("keydown", keepPanel, true)
      container.removeEventListener("pointerdown", resizing, true)
      window.removeEventListener("pointerup", save)
      for (const subscription of subscriptions) subscription.dispose()
      api.dispose()
    },
  }
}

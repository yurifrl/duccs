import { PanelToggle } from "@duck/ui"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import {
  collapsePanel, type DockEdge, type LayoutControl, mergeLayout, positionPanel, visibleLayout,
} from "./dock-layout"
import { mountDock } from "./dock-renderer"

export interface DockPanel {
  key: string
  title: string
  content: ReactNode
}

interface ChatDockProps {
  panels: readonly DockPanel[]
  active: string
  maximized?: boolean
  control: LayoutControl
  onActive: (key: string) => void
  narrow: boolean
  children: ReactNode
}

const edges: Record<DockEdge, string> = {
  left: "Dock left", right: "Dock right", bottom: "Dock below", center: "Group in center",
}

function LayoutStatus({ control, missing }: { control: LayoutControl; missing: string[] }) {
  if (control.unreadable) {
    return (
      <div className="layout-status" role="alert">
        The saved layout cannot be read. Changes stay in this window until you reset it.
        <button onClick={control.reset}>Reset layout</button>
      </div>
    )
  }
  if (control.error) {
    const describe = (layout: LayoutControl["layout"]) => layout.groups.map(({ edge, panels }) =>
      `${edges[edge]} · ${panels.join(", ")}`).join(" / ")
    return (
      <div className="layout-status" role="alert">
        {control.error.message}
        <details>
          <summary>Compare layouts</summary>
          <p>This window · {describe(control.layout)}</p>
          <p>Saved · {describe(control.stored)}</p>
        </details>
        <button onClick={control.discard}>Use saved</button>
        <button onClick={() => control.save(control.layout, true)}>Keep this layout</button>
      </div>
    )
  }
  return missing.length ? (
    <div className="layout-status" role="status">Unavailable panels · {missing.join(", ")}</div>
  ) : null
}

type Hosts = Map<string, { title: string; element: HTMLElement }>

function PanelPortal({ panel, hosts }: { panel: DockPanel; hosts: Hosts }) {
  const [element] = useState(() => {
    const target = document.createElement("div")
    target.id = `dock-${panel.key}`
    target.className = "dock-surface"
    target.dataset.panel = panel.key
    return target
  })
  useLayoutEffect(() => {
    hosts.set(panel.key, { title: panel.title, element })
  }, [panel.key, panel.title, hosts, element])
  return createPortal(panel.content, element)
}

/** Each portal has the same target for the entire time its panel belongs to this room. */
export function ChatDock({ panels, active, maximized, control, narrow, onActive, children }: ChatDockProps) {
  const container = useRef<HTMLDivElement>(null)
  const parked = useRef<HTMLDivElement>(null)
  const dock = useRef<ReturnType<typeof mountDock> | undefined>(undefined)
  const [hosts] = useState(() => new Map<string, { title: string; element: HTMLElement }>())
  const [chosen, choose] = useState<string>()
  const [tabOrder, setTabOrder] = useState<string[]>([])
  const [small, setSmall] = useState<boolean>()
  const stacked = small ?? narrow
  const latest = useRef({ control, onActive, stacked })
  // A room tab can show a panel even when it is folded in the saved split.
  const layout = maximized ? collapsePanel(control.layout, active, false) : control.layout
  const keys = panels.map(({ key }) => key)
  const { groups, missing } = visibleLayout(layout, keys, active, stacked, tabOrder)
  const selected = groups.find((group) => group.panels.includes(active))?.active ?? groups[0]!.active

  useLayoutEffect(() => {
    const instance = mountDock(
      container.current!, parked.current!, hosts,
      (key) => latest.current.onActive(key),
      (groups, key) => {
        const { control, onActive, stacked } = latest.current
        if (stacked) setTabOrder(groups.flatMap((group) => group.panels))
        else control.save(mergeLayout(control.layout, groups, key))
        onActive(key)
      },
    )
    dock.current = instance
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width
      if (width) setSmall(width < 540)
    })
    observer?.observe(container.current!)
    return () => {
      observer?.disconnect()
      dock.current = undefined
      instance.dispose()
    }
  }, [hosts])
  useLayoutEffect(() => {
    latest.current = { control, onActive, stacked }
    for (const [key, host] of hosts) {
      if (keys.includes(key)) continue
      host.element.remove()
      hosts.delete(key)
    }
    // The room strip already exposes Files and Pages. Keep the full header for mixed groups.
    const headerless = !stacked ? groups.find(({ edge, panels }) =>
      edge === "center" && panels.every((key) => key === "files" || key === "pages"))?.id : undefined
    dock.current?.sync(groups, selected, headerless, maximized)
    if (active !== selected && !layout.collapsed.includes(selected)) onActive(selected)
  })

  function toggle(key: string) {
    const hidden = layout.collapsed.includes(key)
    const next = collapsePanel(stacked ? layout : mergeLayout(layout, groups, selected), key, !hidden)
    if (!hidden && keys.every((id) => next.collapsed.includes(id))) return
    control.save(next)
    if (hidden) onActive(key)
    else if (key === selected) onActive(keys.find((id) => !next.collapsed.includes(id))!)
  }

  const available = panels.filter(({ key }) => !layout.collapsed.includes(key))
  const pick = available.find(({ key }) => key === chosen) ?? available.find(({ key }) => key === selected) ?? available[0]
  const group = groups.find(({ panels }) => pick && panels.includes(pick.key))
  const chat = groups.find(({ panels }) => panels.includes("chat"))
  const reorder = (by: number) => {
    if (!pick || !group) return
    const panels = [...group.panels]
    const index = panels.indexOf(pick.key)
    panels.splice(index, 1)
    panels.splice(Math.max(0, index + by), 0, pick.key)
    setTabOrder(panels)
    onActive(pick.key)
  }
  const resize = (by: number) => {
    if (!group) return
    const size = Math.max(0.15, Math.min(0.85, group.size + by))
    control.save(mergeLayout(layout, groups.map((item) => item === group ? { ...item, size } : item), selected))
  }
  return (
    <>
      <div className="workspace-tabs">
        {children}
        {!maximized && <>
          <details className="layout-tools" onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.currentTarget.open = false
              event.currentTarget.querySelector("summary")?.focus()
            }
          }}>
            <summary aria-label="Arrange panels" title="Arrange panels">Layout</summary>
            <div>
              {pick && group && <>
                <label>Panel
                  <select value={pick.key} onChange={(event) => choose(event.target.value)}>
                    {available.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
                  </select>
                </label>
                {stacked ? (
                  <div className="layout-actions">
                    <button onClick={() => reorder(-1)}>Move tab earlier</button>
                    <button onClick={() => reorder(1)}>Move tab later</button>
                  </div>
                ) : <label>Position
                  <select aria-label={`${pick.title} position`} value={group.edge} onChange={(event) => {
                    const next = positionPanel(groups, pick.key, event.target.value as DockEdge)
                    control.save(mergeLayout(layout, next, pick.key))
                    onActive(pick.key)
                  }}>
                    {Object.entries(edges).map(([edge, label]) => <option key={edge} value={edge}>{label}</option>)}
                  </select>
                </label>}
                <div className="layout-actions">
                  {!stacked && <>
                    <button onClick={() => resize(-0.05)} aria-label="Shrink group">−</button>
                    <button onClick={() => resize(0.05)} aria-label="Enlarge group">+</button>
                  </>}
                  {pick.key !== "chat" && available.length > 1 && (
                    <button onClick={() => toggle(pick.key)}>Collapse {pick.title}</button>
                  )}
                </div>
              </>}
              {narrow ? <small>Compact changes stay in this window.</small> : <button onClick={control.reset}>Reset layout</button>}
            </div>
          </details>
          {panels.filter(({ key }) => key !== "chat" && layout.collapsed.includes(key)).map(({ key, title }) => (
            <PanelToggle key={key} controls={`dock-${key}`} side="left" expanded={false} label={`Show ${title}`} onClick={() => toggle(key)} />
          ))}
          <PanelToggle
            controls="dock-chat"
            side={chat?.edge ?? layout.groups.find((item) => item.panels.includes("chat"))?.edge}
            label={chat ? "Hide chat" : "Show chat"}
            expanded={!!chat}
            onClick={() => toggle("chat")}
          />
        </>}
      </div>
      <div className="dock-stage">
        <LayoutStatus control={control} missing={missing} />
        <div className="dock-mount" ref={container} />
        <div ref={parked} hidden />
      </div>
      {panels.map((panel) => <PanelPortal key={panel.key} panel={panel} hosts={hosts} />)}
    </>
  )
}

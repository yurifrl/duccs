import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"

type Dock = "right" | "left" | "bottom"

/** Keep the same conversation mounted while changing the size or position of its sibling. */
export function ChatDock({
  name,
  chat,
  children,
  context,
  hidden,
  log,
}: {
  name: string
  chat: ReactNode
  children: ReactNode
  context?: string
  hidden: boolean
  log: RefObject<HTMLDivElement | null>
}) {
  const split = !!children
  const docked = split && !hidden
  const [preferred, setPreferred] = useState<Dock>("right")
  const [stacked, setStacked] = useState(false)
  const side = stacked ? "bottom" : preferred
  const [share, setShare] = useState(29)
  const area = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!area.current || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setStacked(entry.contentRect.width < 630)
    })
    observer.observe(area.current)
    return () => observer.disconnect()
  }, [])
  const resize = (value: number) => setShare(Math.min(60, Math.max(25, Math.round(value))))
  return (
    <div
      ref={area}
      className={"workspace-body " + (split ? side : "solo")}
      style={{ "--share": share + "%" } as React.CSSProperties}
    >
      {split && <div className="workspace-content">{children}</div>}
      {docked && (
        <div
          className="workspace-grip"
          role="separator"
          aria-label="Resize chat"
          tabIndex={0}
          aria-valuenow={share}
          aria-valuemin={25}
          aria-valuemax={60}
          aria-orientation={side === "bottom" ? "horizontal" : "vertical"}
          onKeyDown={(e) => {
            if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault()
              resize(
                share + (e.key === "ArrowUp" || e.key === "ArrowLeft" ? 5 : -5) * (side === "left" ? -1 : 1),
              )
            }
          }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const r = area.current!.getBoundingClientRect()
            resize(
              100 *
                (side === "bottom"
                  ? (r.bottom - e.clientY) / r.height
                  : side === "left"
                  ? (e.clientX - r.left) / r.width
                  : (r.right - e.clientX) / r.width),
            )
          }}
        />
      )}
      <section className="workspace-chat" hidden={split && hidden} aria-label="Channel chat">
        {docked && (
          <>
            <div className="dock-bar">
              <b>Chat</b>
              <span>#{name}</span>
              {!stacked && (
                <select
                  aria-label="Chat position"
                  value={side}
                  onChange={(e) => setPreferred(e.target.value as Dock)}
                >
                  <option value="right">Dock right</option>
                  <option value="left">Dock left</option>
                  <option value="bottom">Dock below</option>
                </select>
              )}
            </div>
            {context && (
              <div className="scope" title={context}>
                Active · {context.split("/").at(-1)}
              </div>
            )}
          </>
        )}
        <div className="conversation" ref={log}>
          {chat}
        </div>
      </section>
    </div>
  )
}

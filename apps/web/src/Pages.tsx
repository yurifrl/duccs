import type { CommandPayloads, Tab } from "@duck/contracts"
import { TabButton, palette, type TabStatus } from "@duck/ui"
import { useState } from "react"

export type DirectoryPage = Tab & { expectedVersion: number }

type Directory = {
  pages: DirectoryPage[]
  status: Record<string, TabStatus>
  open: (id: string) => void
  update: (page: DirectoryPage, change: CommandPayloads["page.update"]["change"]) => Promise<boolean>
}

const action = {
  border: 0,
  background: "transparent",
  cursor: "pointer",
  color: palette.muted,
  padding: "7px 5px",
  fontSize: 12,
}

function PageRow({
  page,
  status,
  open,
  update,
}: Pick<Directory, "open" | "update"> & {
  page: DirectoryPage
  status: TabStatus | undefined
}) {
  const [editing, setEditing] = useState<DirectoryPage>()
  const name = page.title || page.type
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "9px 0",
        borderBottom: "1px solid " + palette.line,
      }}
    >
      {editing ? (
        <form
          style={{ flex: 1, minWidth: 0 }}
          onSubmit={async (event) => {
            event.preventDefault()
            const title = String(new FormData(event.currentTarget).get("title")).trim()
            if (!title) return
            if (title !== (editing.title || editing.type) && !(await update(editing, { title }))) return
            setEditing((current) => current === editing ? undefined : current)
          }}
        >
          <input
            aria-label="Page name"
            autoFocus
            required
            pattern=".*\S.*"
            name="title"
            defaultValue={editing.title || editing.type}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation()
                setEditing(undefined)
              }
            }}
            style={{ width: "100%", boxSizing: "border-box", padding: 6 }}
          />
          <button style={action}>Save</button>
          <button type="button" style={action} onClick={() => setEditing(undefined)}>
            Cancel
          </button>
        </form>
      ) : (
        <>
          <button
            style={{ ...action, textAlign: "left", flex: 1, minWidth: 0, overflowWrap: "anywhere" }}
            title={page.surfaceId ?? page.id}
            onClick={() => open(page.id)}
          >
            <strong style={{ color: palette.ink, fontSize: 14 }}>{name}</strong>
            {status?.dot && <span style={{ color: palette.accent }}> ●</span>}
            <div style={{ marginTop: 6 }}>
              {status?.owner?.name ?? page.duckId} · {page.type}
              {status?.version && " · v" + status.version}
            </div>
          </button>
          <button style={action} onClick={() => setEditing(page)}>
            Rename
          </button>
          <button
            style={{ ...action, color: palette.accentDark }}
            onClick={() => update(page, { pinned: page.pinned === false })}
          >
            {page.pinned === false ? "Pin" : "Unpin"}
          </button>
        </>
      )}
    </div>
  )
}

export function Pages({ pages, status, open, update }: Directory) {
  return (
    <section aria-label="Pages in this chat" style={{ width: "100%", maxWidth: 880, color: palette.ink }}>
      <h2 style={{ fontSize: 23, letterSpacing: "-.035em" }}>Pages · {pages.length}</h2>
      {!pages.length && <p>Pages created by ducks in this chat will appear here.</p>}
      {pages.map((page) => (
        <PageRow key={page.id} page={page} status={status[page.id]} open={open} update={update} />
      ))}
    </section>
  )
}

export function PagesMenu({ current, ...directory }: Directory & { current: string }) {
  const [shown, setShown] = useState(false)
  function select(id: string) {
    setShown(false)
    directory.open(id)
  }
  return (
    <div
      style={{ position: "relative" }}
      onMouseEnter={() => setShown(true)}
      onMouseLeave={(event) => {
        if (!event.currentTarget.contains(document.activeElement)) setShown(false)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setShown(false)
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.querySelector("button")?.focus()
          setShown(false)
        }
      }}
    >
      <TabButton
        label="Pages"
        selected={current === "pages"}
        status={{ count: directory.pages.length }}
        aria-expanded={shown}
        onFocus={() => setShown(true)}
        onClick={() => select("pages")}
      />
      {shown && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: -90,
            width: "min(380px, 76vw)",
            padding: "0 16px 10px",
            background: palette.paper,
            border: "1px solid " + palette.line,
            boxShadow: "0 10px 32px #0003",
            borderRadius: 8,
            maxHeight: "60vh",
            overflowY: "auto",
            zIndex: 5,
          }}
        >
          <Pages {...directory} open={select} />
          <button style={action} onClick={() => select("pages")}>
            View all pages →
          </button>
        </div>
      )}
    </div>
  )
}

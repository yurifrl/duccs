import { useEffect, useRef, useState } from "react"
import { CodingLanguageSchema, type CodingLanguage } from "@duck/contracts"
import { FileDialog } from "@duck/ui"

import { languageOf, profiles } from "../profiles"
import { reference } from "../reference"
import type { CodingSession } from "../session"

function selectedTopic(session: CodingSession) {
  const { editor } = session.view
  const active = editor.selection()
  const project = session.project?.selection.language
  const language = (session.currentFile() ? project : active && languageOf(active.path))
    ?? project ?? CodingLanguageSchema.options[0]

  // Only use a recognized topic as a search term. Never copy a free-form selection into the dialog.
  const buffer = active && editor.buffer(active.path)
  if (active && buffer && buffer.revision === active.revision && buffer.fileId === active.fileId) {
    const left = buffer.text.slice(Math.max(0, active.from - 64), active.from).match(/\w+$/)?.[0] ?? ""
    const right = buffer.text.slice(active.from, active.from + 64).match(/^\w+/)?.[0] ?? ""
    const selected = active.to - active.from <= 64 && buffer.text.slice(active.from, active.to)
    const topic = reference[language].find(([name]) => name === selected || name.match(/(\w+)!?$/)?.[1] === left + right)
    if (topic) return { language, query: topic[0] }
  }
  return { language, query: "" }
}

export function Reference({ session }: { session: CodingSession }) {
  const [{ language, query }, setSearch] = useState(() => selectedTopic(session))
  const search = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  useEffect(() => {
    search.current?.focus()
    search.current?.select()
  }, [])
  useEffect(() => { if (results.current) results.current.scrollTop = 0 }, [language, query])

  const needle = query.trim().toLowerCase()
  const terms = needle.split(/\s+/)
  const rank = (name: string) => name === needle ? 0 : name.includes(needle) ? 1 : 2
  const entries = reference[language].filter(topic => {
    const text = topic.join(" ").toLowerCase()
    return terms.every(term => text.includes(term))
  }).sort(([a], [b]) => rank(a.toLowerCase()) - rank(b.toLowerCase()))
  const close = () => { if (session.referenceOpen) session.toggleReference() }
  return (
    <FileDialog title="Reference" dismiss={close}>
      <div className="coding-lookup">
        <input ref={search} type="search" aria-label="Search reference" placeholder="Search symbols or examples"
          value={query} onChange={e => setSearch({ language, query: e.target.value })}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === "Escape") {
              event.preventDefault()
              close()
            } else if (event.key === "ArrowDown" || event.key === "Enter") {
              event.preventDefault()
              results.current?.focus()
            }
          }}
        />
        <select aria-label="Reference language" value={language} onChange={event => {
          setSearch({ language: event.target.value as CodingLanguage, query: "" })
          search.current?.focus()
        }}>
          {CodingLanguageSchema.options.map(id => <option key={id} value={id}>{profiles[id].name}</option>)}
        </select>
      </div>
      <div className="coding-topics" ref={results} role="region" aria-label="Reference entries" tabIndex={0}
        onKeyDown={event => {
          if (event.key === "ArrowUp" && !event.currentTarget.scrollTop) {
            event.preventDefault()
            search.current?.focus()
          }
        }}>
        {!entries.length && <p role="status">No matches in {profiles[language].name}. Try a symbol, header or keyword.</p>}
        {entries.map(([name, source, description, example]) => (
          <article key={name}>
            <h3><code>{name}</code><small>{source}</small></h3>
            <p>{description}</p>
            <pre>{example}</pre>
          </article>
        ))}
      </div>
    </FileDialog>
  )
}

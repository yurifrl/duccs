import {
  DEFAULT_CHANNEL_CERTAINTY,
  MAX_PARALLEL_TURNS_PER_ROOM,
  type ModelRef,
  parallelLimitOf,
  type ProviderCatalog,
  type Room,
  type RoomSettings,
} from "@duck/contracts"
import { FileDialog, type RequestFn } from "@duck/ui"
import { type ReactNode, useState } from "react"

/** What the dialog edits: the channel's settings, with the rules as the lines the person types. */
export interface ChannelDraft {
  description: string
  picks: boolean
  rules: string[]
  /** The certainty as a whole percent, which is what the slider shows. */
  certainty: number
  /** The model the channel answers with; none is the app's own. */
  model?: ModelRef
  parallelLimit: number
}

/** A model as the picker's one value: the provider and the model id, which a provider's ids never hold a newline in. */
const modelKey = (model: ModelRef | undefined) => (model ? `${model.provider}\n${model.model}` : "")

/** Every model the person's providers offer, for the picker. */
export function modelChoices(catalog: ProviderCatalog | undefined): { key: string; label: string; model: ModelRef }[] {
  return (catalog?.providers ?? []).flatMap((provider) =>
    provider.models.map((model) => {
      const ref = { provider: provider.id, model: model.id }
      return { key: modelKey(ref), label: `${provider.name} · ${model.name}`, model: ref }
    }))
}

/** The draft a channel's dialog opens with: what it has set, and the app's own values for the rest. */
export function draftOf(room: Room): ChannelDraft {
  return {
    description: room.description ?? "",
    picks: room.agent?.enabled === true,
    rules: [...(room.agent?.rules ?? [])],
    certainty: Math.round((room.agent?.certainty ?? DEFAULT_CHANNEL_CERTAINTY) * 100),
    ...(room.agent?.model ? { model: room.agent.model } : {}),
    parallelLimit: parallelLimitOf(room),
  }
}

/** The settings a draft saves. An empty rule line is not a rule. */
export function settingsOf(draft: ChannelDraft): RoomSettings {
  return {
    description: draft.description.trim(),
    parallelLimit: Math.min(MAX_PARALLEL_TURNS_PER_ROOM, Math.max(1, Math.round(draft.parallelLimit))),
    agent: {
      enabled: draft.picks,
      rules: draft.rules.map((rule) => rule.trim()).filter(Boolean),
      certainty: Math.min(100, Math.max(0, draft.certainty)) / 100,
      ...(draft.model ? { model: draft.model } : {}),
    },
  }
}

/** The channel's own settings: what it is for, who answers a message, and how many ducks run at once. */
export function ChannelSettings({ room, catalog, request, report, children }: {
  room: Room
  /** The providers' models, for the model the channel answers with. */
  catalog: ProviderCatalog | undefined
  request: RequestFn
  report(message: string): void
  /** What else can be done to the channel, offered under its settings. */
  children?: ReactNode
}) {
  const [draft, setDraft] = useState<ChannelDraft>()
  const [busy, setBusy] = useState(false)
  const choices = modelChoices(catalog)
  const change = (next: Partial<ChannelDraft>) => setDraft((current) => current && { ...current, ...next })

  async function save() {
    if (!draft || busy) return
    setBusy(true)
    try {
      const result = await request("room.settings.set", { roomId: room.id, settings: settingsOf(draft) })
      if (result.ok) setDraft(undefined)
      else report(result.error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" onClick={() => setDraft(draftOf(room))}>Channel settings</button>
      {draft && (
        <FileDialog title={`#${room.name} settings`} dismiss={() => !busy && setDraft(undefined)}>
          <div className="channel-settings">
          <label>
            Description
            <textarea rows={3} value={draft.description} disabled={busy}
              onChange={(event) => change({ description: event.target.value })} />
          </label>
          <p>What this channel is for. The channel reads it when it decides who answers.</p>

          <fieldset disabled={busy}>
            <legend>Who answers a message</legend>
            <label>
              <input type="radio" name="answers" checked={!draft.picks} onChange={() => change({ picks: false })} />
              Every duck
            </label>
            <label>
              <input type="radio" name="answers" checked={draft.picks} onChange={() => change({ picks: true })} />
              The channel picks
            </label>
          </fieldset>

          {draft.picks && (
            <>
              <fieldset disabled={busy}>
                <legend>Rules</legend>
                <p>Plain words, such as: questions about tests go to duck.</p>
                <ul className="channel-rules">
                  {draft.rules.map((rule, index) => (
                    <li key={index}>
                      <input type="text" value={rule} aria-label={`Rule ${index + 1}`}
                        onChange={(event) => change({ rules: draft.rules.with(index, event.target.value) })} />
                      <button type="button" aria-label={`Remove rule ${index + 1}`}
                        onClick={() => change({ rules: draft.rules.toSpliced(index, 1) })}>×</button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => change({ rules: [...draft.rules, ""] })}>Add rule</button>
              </fieldset>

              <label>
                Certainty: {draft.certainty}%
                <input type="range" min={0} max={100} step={5} value={draft.certainty} disabled={busy}
                  onChange={(event) => change({ certainty: Number(event.target.value) })} />
              </label>
              <p>How sure the quick check must be before a duck answers. Below it, the channel answers itself.</p>

              <label>
                Model
                <select value={modelKey(draft.model)} disabled={busy}
                  onChange={(event) => {
                    const chosen = choices.find((choice) => choice.key === event.target.value)?.model
                    setDraft((current) => {
                      if (!current) return current
                      const { model: _, ...rest } = current
                      return chosen ? { ...rest, model: chosen } : rest
                    })
                  }}>
                  <option value="">App default</option>
                  {/* A model the providers no longer list stays chosen until the person changes it. */}
                  {draft.model && !choices.some((choice) => choice.key === modelKey(draft.model)) && (
                    <option value={modelKey(draft.model)}>{draft.model.provider} · {draft.model.model}</option>
                  )}
                  {choices.map((choice) => <option key={choice.key} value={choice.key}>{choice.label}</option>)}
                </select>
              </label>
              <p>What the channel answers with when it answers itself. Ducks keep their own models.</p>
            </>
          )}

          <label>
            Ducks at once
            <input type="number" min={1} max={MAX_PARALLEL_TURNS_PER_ROOM} value={draft.parallelLimit} disabled={busy}
              onChange={(event) => change({ parallelLimit: Number(event.target.value) })} />
          </label>
          <p>How many ducks answer in this channel at the same time. The rest wait their turn.</p>

          </div>
          {children && <div className="channel-actions">{children}</div>}
          <footer>
            <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>Cancel</button>
            <button type="button" className="primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          </footer>
        </FileDialog>
      )}
    </>
  )
}

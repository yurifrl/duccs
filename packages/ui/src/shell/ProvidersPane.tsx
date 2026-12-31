import {
  MAX_PROVIDER_KEY_LENGTH,
  ProviderKeyValueSchema,
  type StorageMode,
  type CustomAgent,
  type FoundProvider,
  hasProviderVerb,
  hiddenIdsAfter,
  type ModelRef,
  type Provider,
  type ProviderCatalog,
  providerEntry,
  type ProviderEntry,
  ProviderEntrySchema,
  type ProviderStatus,
  providerVerbs,
  type RegistryEntry,
  type Settings,
} from "@duck/contracts"
import { useRef, useState } from "react"
import { Input, Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import {
  Card,
  CardRow,
  EMPTY,
  EnvRows,
  FIELD,
  Field,
  KICKER,
  LINE,
  META,
  MONO,
  NAME,
  NOTE,
  Pill,
  PrimaryButton,
  ProviderMark,
  ProviderRow,
  Section,
  Toggle,
  Verb,
} from "./page-parts"
import { pressable } from "./pressable"
import { SchemaForm } from "./SchemaForm"

/** What a status reads as, in the pill and above a provider's page (§3). */
const STATUS_WORD: Record<ProviderStatus["state"], string> = {
  connected: "Connected",
  "not-connected": "Not connected",
  "not-downloaded": "Not downloaded",
  error: "Error",
}

const STATUS_TONE: Record<ProviderStatus["state"], "plain" | "accent" | "error"> = {
  connected: "accent",
  "not-connected": "plain",
  "not-downloaded": "plain",
  error: "error",
}

export type ProvidersPaneProps = {
  storageMode?: StorageMode
  /** What `providers.list` answered: the providers, and the verbs each source behind them carries. */
  catalog: ProviderCatalog
  settings: Settings | undefined
  /** What the last `providers.scan` found, which is what "Found on this computer" lists (§3). */
  found: readonly FoundProvider[]
  /** The model every duck names, so a provider's page counts the ducks running on it. */
  duckModels: readonly (ModelRef | undefined)[]
  /** The provider whose page is open; no value shows the list. */
  open: string | undefined
  busy: boolean
  onOpen: (providerId?: string) => void
  onScan: () => void
  onRestart: (providerId?: string) => void
  onCheckUpdate: (providerId: string) => void
  onRegistrySearch: (query: string) => Promise<readonly RegistryEntry[]>
  onRegistryInstall: (source: string, entryId: string) => void
  onRegistryRemove: (source: string, entryId: string) => void
  /** Writes one provider's app-owned entry, which the settings document then carries (§3, §11). */
  onEntry: (providerId: string, entry: ProviderEntry) => void
  /**
   * Saves a key the person typed, or takes the saved one out with `null` (§11), answering whether it
   * landed: the box keeps what was typed when the store refused, so the key is not lost.
   */
  onKey: (providerId: string, value: string | null) => Promise<boolean>
  onLocalDetection: (on: boolean) => void
  onDefaultModel: (model: ModelRef | undefined) => void
  onAddAgent: () => void
  onEditAgent: (agent: CustomAgent) => void
  onDeleteAgent: (agent: CustomAgent) => void
}

/**
 * The providers page (§3): every provider the sources offer, and the page behind one of them. It is
 * its own pane rather than a settings section, so a settings layout decides where it mounts; the
 * layout passes the verbs and the settings document, and this file draws no control whose verb—or
 * whose data—is missing.
 */
export function ProvidersPane(props: ProvidersPaneProps) {
  const provider = props.catalog.providers.find((row) => row.id === props.open)
  if (provider === undefined) return <ProviderList {...props} />
  return <ProviderPage {...props} provider={provider} />
}

/** The list view: "Connected", "Other providers", and the blocks the sources' verbs bring (§3). */
function ProviderList({
  catalog,
  settings,
  found,
  busy,
  onOpen,
  onScan,
  onRestart,
  onCheckUpdate,
  onRegistrySearch,
  onRegistryInstall,
  onRegistryRemove,
  onLocalDetection,
  onAddAgent,
  onEditAgent,
  onDeleteAgent,
}: ProvidersPaneProps) {
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()
  const named = catalog.providers.filter(
    (provider) =>
      needle === "" ||
      provider.name.toLowerCase().includes(needle) ||
      provider.id.toLowerCase().includes(needle),
  )
  const connected = named.filter((provider) => provider.status.state === "connected")
  const others = named.filter((provider) => provider.status.state !== "connected")
  const updating = catalog.providers.filter((provider) => provider.version?.available !== undefined)
  const scanning = hasProviderVerb(catalog, "scan")
  const installable = hasProviderVerb(catalog, "registry")
  const agents = settings?.customAgents ?? []

  return (
    <View flexDirection="column" maxWidth={720} width="100%">
      <Text {...KICKER}>providers</Text>
      <Text fontSize={13} lineHeight="19px" color={palette.muted} marginTop={6} maxWidth={600}>
        Open a provider to manage its API key, choose models or set a default for new ducks.
      </Text>

      <Section
        kicker="connected"
        action={
          <View flexDirection="row" alignItems="center" gap={8}>
            {updating.length === 0 || !hasProviderVerb(catalog, "checkUpdate") ? null : (
              <Verb
                label="update all"
                onPress={() => {
                  for (const provider of updating) onCheckUpdate(provider.id)
                }}
                disabled={busy}
              />
            )}
            <TextArea
              aria-label="search providers"
              placeholder="Search providers"
              value={query}
              onChangeText={setQuery}
              rows={1}
              width={200}
              {...FIELD}
            />
          </View>
        }
      >
        {connected.length === 0 ? (
          <Text {...EMPTY}>
            {catalog.providers.length === 0
              ? "no provider is registered"
              : "nothing matches that search"}
          </Text>
        ) : (
          <Card list="connected providers">
            {connected.map((provider, index) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                first={index === 0}
                onOpen={() => onOpen(provider.id)}
              />
            ))}
          </Card>
        )}
      </Section>

      {others.length === 0 ? null : (
        <Section kicker="other providers">
          <Card list="other providers">
            {others.map((provider, index) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                first={index === 0}
                onOpen={() => onOpen(provider.id)}
              />
            ))}
          </Card>
        </Section>
      )}

      {scanning ? (
        <FoundSection
          found={found}
          agents={agents}
          busy={busy}
          onScan={onScan}
          onEditAgent={onEditAgent}
        />
      ) : null}

      {installable ? (
        <RegistrySection
          known={catalog.providers.map((provider) => provider.id)}
          busy={busy}
          onSearch={onRegistrySearch}
          onInstall={onRegistryInstall}
          onRemove={onRegistryRemove}
        />
      ) : null}

      {scanning || installable ? (
        <Section
          kicker="custom agents"
          note="ACP agents that the app starts on this computer."
          action={
            <View flexDirection="row" alignItems="center" gap={8}>
              {hasProviderVerb(catalog, "restart") ? (
                <Verb label="restart agents" onPress={() => onRestart()} disabled={busy} />
              ) : null}
              <Verb label="+ add agent" onPress={onAddAgent} disabled={busy} />
            </View>
          }
        >
          {agents.length === 0 ? (
            <Text {...EMPTY}>no custom agent yet</Text>
          ) : (
            <Card list="custom agents">
              {agents.map((agent, index) => (
                <AgentRow
                  key={agent.id}
                  agent={agent}
                  first={index === 0}
                  busy={busy}
                  onEdit={() => onEditAgent(agent)}
                  onDelete={() => onDeleteAgent(agent)}
                />
              ))}
            </Card>
          )}
        </Section>
      ) : null}

      {scanning ? (
        <Section
          kicker="local detection"
          note="Where the app looks for local model servers and ACP agents."
        >
          <Card>
            <CardRow first>
              <Text {...NOTE} flex={1}>
                Look for local models and agents
              </Text>
              <Toggle
                label="Look for local models and agents"
                checked={settings?.localDetection ?? true}
                onToggle={() => onLocalDetection(!(settings?.localDetection ?? true))}
                disabled={busy || settings === undefined}
              />
            </CardRow>
          </Card>
        </Section>
      ) : null}
    </View>
  )
}

/** One ACP agent the person added by hand: what starts it, and the verbs that change that (§3). */
function AgentRow({
  agent,
  first,
  busy,
  onEdit,
  onDelete,
}: {
  agent: CustomAgent
  first: boolean
  busy: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <CardRow first={first}>
      <ProviderMark name={agent.name} />
      <View flex={1} minWidth={0}>
        <Text {...NAME} {...LINE}>
          {agent.name}
        </Text>
        <Text {...MONO} {...LINE} marginTop={3}>
          {[agent.command, ...agent.args].join(" ")}
        </Text>
      </View>
      <View flexDirection="row" alignItems="center" gap={8}>
        <Verb label="edit" onPress={onEdit} disabled={busy} />
        <Verb label="delete" onPress={onDelete} disabled={busy} danger />
      </View>
    </CardRow>
  )
}

/**
 * "Found on this computer": what a source that can look around reported, and whether it is already
 * an agent of this app (§3). A row nothing has added carries no verb: installing a found runtime is a
 * source's own verb, and this phase ships none.
 */
function FoundSection({
  found,
  agents,
  busy,
  onScan,
  onEditAgent,
}: {
  found: readonly FoundProvider[]
  agents: readonly CustomAgent[]
  busy: boolean
  onScan: () => void
  onEditAgent: (agent: CustomAgent) => void
}) {
  return (
    <Section
      kicker="found on this computer"
      action={<Verb label="scan again" onPress={onScan} disabled={busy} />}
    >
      {found.length === 0 ? (
        <Text {...EMPTY}>nothing found yet</Text>
      ) : (
        <Card list="found on this computer">
          {found.map((row, index) => {
            const agent = agents.find((entry) => entry.id === row.id)
            return (
              <CardRow key={row.id} first={index === 0}>
                <ProviderMark name={row.name} />
                <View flex={1} minWidth={0}>
                  <Text {...NAME} {...LINE}>
                    {row.name}
                  </Text>
                  <Text {...META} {...LINE} marginTop={3}>
                    {row.line}
                  </Text>
                </View>
                {agent === undefined ? null : (
                  <View flexDirection="row" alignItems="center" gap={8}>
                    <Pill label="Added" />
                    <Verb label="edit" onPress={() => onEditAgent(agent)} disabled={busy} />
                  </View>
                )}
              </CardRow>
            )
          })}
        </Card>
      )}
    </Section>
  )
}

/** "ACP registry": search the sources' catalogues, and install or remove what they list (§3). */
function RegistrySection({
  known,
  busy,
  onSearch,
  onInstall,
  onRemove,
}: {
  known: readonly string[]
  busy: boolean
  onSearch: (query: string) => Promise<readonly RegistryEntry[]>
  onInstall: (source: string, entryId: string) => void
  onRemove: (source: string, entryId: string) => void
}) {
  const [query, setQuery] = useState("")
  const [entries, setEntries] = useState<readonly RegistryEntry[] | undefined>(undefined)
  const [asking, setAsking] = useState(false)
  const taken = new Set(known)

  const search = async () => {
    setAsking(true)
    try {
      setEntries(await onSearch(query.trim()))
    } finally {
      setAsking(false)
    }
  }

  return (
    <Section
      kicker="acp registry"
      note="Install agents on this server. Remove runtime keeps agent settings, credentials, and conversations."
    >
      <View flexDirection="row" alignItems="flex-end" gap={8}>
        <Field label="search registry" fill>
          <TextArea
            aria-label="search registry"
            placeholder="Search registry"
            value={query}
            onChangeText={setQuery}
            rows={1}
            disabled={busy || asking}
            {...FIELD}
          />
        </Field>
        <Verb label="search" onPress={() => void search()} disabled={busy || asking} />
      </View>
      {entries === undefined ? null : entries.length === 0 ? (
        <Text {...EMPTY} marginTop={10}>
          nothing matches that search
        </Text>
      ) : (
        <View marginTop={12}>
          <Card list="registry entries">
            {entries.map((entry, index) => (
              <CardRow key={`${entry.source}/${entry.id}`} first={index === 0}>
                <View flex={1} minWidth={0}>
                  <Text {...NAME} {...LINE}>
                    {entry.name}
                  </Text>
                  <Text {...META} {...LINE} marginTop={3}>
                    {entry.description}
                  </Text>
                </View>
                {taken.has(entry.id) ? (
                  <View flexDirection="row" alignItems="center" gap={8}>
                    <Pill label="Added" />
                    <Verb
                      label="remove"
                      onPress={() => onRemove(entry.source, entry.id)}
                      disabled={busy}
                      danger
                    />
                  </View>
                ) : (
                  <PrimaryButton
                    label="add"
                    onPress={() => onInstall(entry.source, entry.id)}
                    disabled={busy}
                  />
                )}
              </CardRow>
            ))}
          </Card>
        </View>
      )}
    </Section>
  )
}

/** One provider's own page (§3): what runs it, its settings, its models, its environment and its use. */
function ProviderPage({
  storageMode = "local",
  provider,
  catalog,
  settings,
  duckModels,
  busy,
  onOpen,
  onRestart,
  onCheckUpdate,
  onEntry,
  onKey,
  onDefaultModel,
}: ProvidersPaneProps & { provider: Provider }) {
  const entry = settings === undefined ? undefined : providerEntry(settings, provider.id)
  const editable = entry !== undefined && !busy
  const verbs = providerVerbs(catalog, provider.id)
  const users = duckModels.filter((model) => model?.provider === provider.id).length
  const first = provider.models[0]
  const isDefault = settings?.defaultModel?.provider === provider.id
  const said = [
    isDefault ? "Default for new ducks" : undefined,
    users === 0 ? undefined : `${users} ${users === 1 ? "duck uses" : "ducks use"} it`,
  ].filter((part): part is string => part !== undefined)
  const write = (next: ProviderEntry) => onEntry(provider.id, next)

  return (
    <View flexDirection="column" maxWidth={720} width="100%">
      <View flexDirection="row" alignItems="center" gap={6}>
        <View {...pressable(() => onOpen(undefined), "back to providers")}>
          <Text {...KICKER} color={palette.muted} textDecorationLine="underline">
            providers
          </Text>
        </View>
        <Text {...KICKER}>› {provider.name}</Text>
      </View>

      <View flexDirection="row" alignItems="center" gap={12} marginTop={12}>
        <ProviderMark name={provider.name} size={30} />
        <View flexDirection="row" alignItems="center" gap={8} flex={1} minWidth={0}>
          <Text
            fontSize={20}
            lineHeight="24px"
            fontWeight="700"
            color={palette.ink}
            {...LINE}
            flexShrink={1}
          >
            {provider.name}
          </Text>
          <Pill
            label={provider.key && provider.status.state === "connected" ? "Configured" : STATUS_WORD[provider.status.state]}
            tone={STATUS_TONE[provider.status.state]}
          />
        </View>
      </View>
      <Text {...META} marginTop={6}>
        {said.length === 0 ? provider.status.line : said.join(" · ")}
      </Text>

      {provider.key === undefined ? null : (
        <KeySection
          key={provider.id}
          storageMode={storageMode}
          provider={provider}
          available={catalog.keyStoreAvailable}
          busy={busy}
          onKey={(value) => onKey(provider.id, value)}
        />
      )}

      {provider.version === undefined ? null : (
        <Section
          kicker="runtime"
          action={
            <View flexDirection="row" alignItems="center" gap={8}>
              {provider.version.available === undefined ? null : (
                <Pill label="Update available" tone="accent" />
              )}
              {!verbs.includes("checkUpdate") ? null : (
                <Verb
                  label="check for updates"
                  onPress={() => onCheckUpdate(provider.id)}
                  disabled={busy}
                />
              )}
            </View>
          }
        >
          <Card>
            <CardRow first>
              <Text {...NOTE} flex={1}>
                {provider.version.version}
                {provider.version.installedBy === undefined
                  ? ""
                  : ` · installed by ${provider.version.installedBy}`}
              </Text>
            </CardRow>
            {!verbs.includes("restart") ? null : (
              <CardRow>
                <Text {...NOTE} flex={1}>
                  Starts this provider's runtime again; a turn already running finishes first.
                </Text>
                <Verb label="restart" onPress={() => onRestart(provider.id)} disabled={busy} />
              </CardRow>
            )}
          </Card>
        </Section>
      )}

      {provider.configSchema === undefined ? null : (
        <SchemaForm
          separated
          schema={provider.configSchema}
          value={entry?.config}
          onChange={(next) =>
            write(ProviderEntrySchema.parse({ ...(entry ?? emptyEntry()), config: next }))
          }
          disabled={!editable}
          emptyNote="this provider takes no settings"
        />
      )}

      {provider.models.length === 0 ? null : (
        <ModelsSection provider={provider} entry={entry} disabled={!editable} onEntry={write} />
      )}

      {storageMode === "local" && !provider.key && (
        <EnvironmentSection provider={provider} entry={entry} disabled={!editable} onEntry={write} />
      )}

      <Section kicker="use">
        <Card>
          <CardRow first>
            <View flex={1} minWidth={0}>
              <Text {...MONO}>Default for new ducks</Text>
              <Text {...NOTE} marginTop={3}>
                {first === undefined
                  ? `New ducks start with the app default; ${provider.name} lists no model to start with.`
                  : isDefault
                    ? `New ducks start with ${provider.name}.`
                    : `New ducks start with another provider; ${provider.name}'s first model would take over.`}
              </Text>
            </View>
            {isDefault || first === undefined ? null : (
              <Verb
                label="Make default"
                onPress={() => onDefaultModel({ provider: provider.id, model: first.id })}
                disabled={!editable}
              />
            )}
          </CardRow>
          <CardRow>
            <Text {...MONO} flex={1}>
              Use {provider.name}
            </Text>
            <Toggle
              label={`Use ${provider.name}`}
              checked={entry?.enabled ?? true}
              onToggle={() =>
                write({ ...(entry ?? emptyEntry()), enabled: !(entry?.enabled ?? true) })
              }
              disabled={!editable}
            />
          </CardRow>
        </Card>
      </Section>
    </View>
  )
}

/** The models the picker offers from this provider: the ones left on, and the switch on each (§3). */
function ModelsSection({
  provider,
  entry,
  disabled,
  onEntry,
}: {
  provider: Provider
  entry: ProviderEntry | undefined
  disabled: boolean
  onEntry: (entry: ProviderEntry) => void
}) {
  const [query, setQuery] = useState("")
  const needle = query.trim().toLowerCase()
  const hidden = entry?.hiddenModels ?? []
  const shown = provider.models.filter((model) => !hidden.includes(model.id))
  const listed = provider.models.filter(
    (model) =>
      needle === "" ||
      model.name.toLowerCase().includes(needle) ||
      model.id.toLowerCase().includes(needle),
  )

  return (
    <Section
      kicker="models"
      action={
        <Verb
          label={shown.length === 0 ? "Show all" : "Hide all"}
          onPress={() =>
            onEntry({
              ...(entry ?? emptyEntry()),
              hiddenModels: hiddenIdsAfter(
                hidden,
                provider.models.map((model) => model.id),
                shown.length !== 0,
              ),
            })
          }
          disabled={disabled}
        />
      }
      note={`${shown.length} of ${provider.models.length} models show in the model picker.`}
    >
      <TextArea
        aria-label="search models"
        placeholder="Search models"
        value={query}
        onChangeText={setQuery}
        rows={1}
        marginBottom={10}
        {...FIELD}
      />
      <Card list={`models of ${provider.id}`}>
        {listed.map((model, index) => {
          const on = !hidden.includes(model.id)
          return (
            <CardRow key={model.id} first={index === 0}>
              <View flex={1} minWidth={0}>
                <Text {...NAME} {...LINE}>
                  {model.name}
                </Text>
                <Text {...META} {...LINE} marginTop={3}>
                  {model.id}
                </Text>
              </View>
              <Toggle
                label={`show ${model.name}`}
                checked={on}
                onToggle={() =>
                  onEntry({
                    ...(entry ?? emptyEntry()),
                    hiddenModels: hiddenIdsAfter(hidden, [model.id], on),
                  })
                }
                disabled={disabled}
              />
            </CardRow>
          )
        })}
      </Card>
    </Section>
  )
}

/** A key stays in this provider's input until the store confirms the write. */
function KeySection({
  provider, available, busy, onKey, storageMode,
}: {
  provider: Provider
  available: boolean
  busy: boolean
  onKey: (value: string | null) => Promise<boolean>
  storageMode: StorageMode
}) {
  const [draft, setDraft] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [reading, setReading] = useState(false)
  const [problem, setProblem] = useState("")
  const picker = useRef<HTMLInputElement>(null)
  const production = storageMode === "production"
  const saved = provider.key?.saved
  const source = provider.key?.source
  const disabled = busy || reading

  if (!available) {
    return (
      <Section kicker="API key">
        <Card>
          <CardRow first>
            <Text {...NOTE} flex={1}>
              {production
                ? "Environment only. Set DUCC_SECRETS_KEY on the server to enable encrypted API keys."
                : "System keychain unavailable. DUCCS can read this key from the environment only."}
            </Text>
          </CardRow>
        </Card>
      </Section>
    )
  }

  function change(text: string) {
    setProblem("")
    setDraft(text)
  }

  async function readFile(file: File) {
    setReading(true)
    try {
      if (file.size > MAX_PROVIDER_KEY_LENGTH + 2) throw new Error()
      const parsed = ProviderKeyValueSchema.safeParse(await file.text())
      if (!parsed.success) throw new Error()
      change(parsed.data)
    } catch {
      setProblem("Choose a small text file containing just one API key.")
    } finally {
      setReading(false)
    }
  }

  async function submit(value: string | null) {
    if (disabled) return
    const parsed = value === null ? null : ProviderKeyValueSchema.safeParse(value)
    if (parsed && !parsed.success) {
      setProblem("Enter one API key without spaces or line breaks.")
      return
    }
    if (await onKey(parsed?.data ?? null)) {
      change("")
      setConfirming(false)
    }
  }

  return (
    <Section
      kicker="LLM API key"
      note={production
        ? "Encrypted in PostgreSQL for this workspace. A saved key takes precedence over the server environment."
        : "Stored in your system keychain. A saved key takes precedence over the environment."}
    >
      <Card>
        <CardRow first>
          <View flex={1} minWidth={0}>
            <Text {...MONO}>
              {saved ? "Key saved" : source ? `Using ${source}` : "No saved key"}
            </Text>
            <Text {...NOTE} marginTop={3}>
              {saved
                ? "The key stays hidden. DUCCS will use it on the next turn."
                : "Paste a key or load one from a text file, then save it for this provider."}
            </Text>
          </View>
          {saved && !confirming && (
            <Verb label="remove key" onPress={() => setConfirming(true)} disabled={disabled} danger />
          )}
        </CardRow>
        {saved && confirming ? (
          <CardRow>
            <Text {...NOTE} flex={1}>
              Remove the saved {provider.name} key for {production ? "this workspace" : "this computer"}?
              DUCCS will use an environment key if one is available.
            </Text>
            <Verb label="cancel" onPress={() => setConfirming(false)} disabled={busy} />
            <Verb label="confirm removal" onPress={() => void submit(null)} disabled={busy} danger />
          </CardRow>
        ) : (
          <CardRow>
            <Input
              flex={1}
              minWidth={0}
              aria-label="key"
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              placeholder={saved ? "Enter a replacement key" : `Paste ${provider.name}'s API key`}
              value={draft}
              onChangeText={change}
              onSubmitEditing={() => { if (draft.trim()) void submit(draft) }}
              disabled={disabled}
              {...FIELD}
            />
            <input
              hidden
              type="file"
              ref={picker}
              aria-label="API key text file"
              accept=".txt,.key,text/plain"
              onChange={event => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ""
                if (file) void readFile(file)
              }}
            />
            <Verb label="load file" onPress={() => picker.current?.click()} disabled={disabled} />
            <PrimaryButton
              label={saved ? "replace key" : "save key"}
              onPress={() => void submit(draft)}
              disabled={disabled || !draft.trim() || !!problem}
            />
          </CardRow>
        )}
        {!!problem && <CardRow><Text role="alert" {...NOTE}>{problem}</Text></CardRow>}
      </Card>
    </Section>
  )
}

/**
 * The environment a provider's process gets (§3): named values the person sets here, which the
 * commands that ducks run can read.
 */
function EnvironmentSection({
  provider,
  entry,
  disabled,
  onEntry,
}: {
  provider: Provider
  entry: ProviderEntry | undefined
  disabled: boolean
  onEntry: (entry: ProviderEntry) => void
}) {
  return (
    <Section
      kicker="environment"
      note={`Non-secret variables for the ${provider.name} process. These are stored in plain text and visible to commands that ducks run.`}
    >
      <Card>
        <EnvRows
          entries={Object.entries(entry?.env ?? {})}
          onChange={(next) =>
            onEntry({ ...(entry ?? emptyEntry()), env: Object.fromEntries(next) })
          }
          disabled={disabled}
        />
      </Card>
    </Section>
  )
}

/** A fresh app-owned entry, for a provider the settings document has not written yet (§3, §11). */
function emptyEntry(): ProviderEntry {
  return { hiddenModels: [], env: {}, enabled: true, config: {} }
}

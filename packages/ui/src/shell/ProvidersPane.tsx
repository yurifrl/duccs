import {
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
import { useState } from "react"
import { Text, TextArea, View } from "tamagui"

import { palette } from "../theme"
import {
  EMPTY,
  FIELD,
  Field,
  KICKER,
  LABEL,
  META,
  MONO,
  NAME,
  NOTE,
  Pill,
  PrimaryButton,
  ProviderMark,
  Section,
  Toggle,
  Verb,
} from "./page-parts"
import { pressable } from "./pressable"
import { SchemaForm } from "./SchemaForm"

/** A line that stays on one line, cut with an ellipsis: every row of the page is one column wide. */
const LINE = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
} as const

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
        Where a duck's models come from. Open one for its models, its environment and what runs it.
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
              width={190}
              {...FIELD}
            />
          </View>
        }
      >
        {connected.length === 0 && others.length === 0 ? (
          <Text {...EMPTY}>
            {catalog.providers.length === 0
              ? "no provider is registered"
              : "nothing matches that search"}
          </Text>
        ) : null}
        {connected.length === 0 ? null : (
          <View role="list" aria-label="connected providers">
            {connected.map((provider) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                onOpen={() => onOpen(provider.id)}
              />
            ))}
          </View>
        )}
        {others.length === 0 ? null : (
          <View
            marginTop={connected.length === 0 ? 0 : 14}
            role="list"
            aria-label="other providers"
          >
            <Text {...LABEL} marginLeft={2} marginBottom={8}>
              other providers
            </Text>
            {others.map((provider) => (
              <ProviderRow
                key={provider.id}
                provider={provider}
                onOpen={() => onOpen(provider.id)}
              />
            ))}
          </View>
        )}
      </Section>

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
            <View role="list" aria-label="custom agents">
              {agents.map((agent) => (
                <AgentRow
                  key={agent.id}
                  agent={agent}
                  busy={busy}
                  onEdit={() => onEditAgent(agent)}
                  onDelete={() => onDeleteAgent(agent)}
                />
              ))}
            </View>
          )}
        </Section>
      ) : null}

      {scanning ? (
        <Section
          kicker="local detection"
          note="Where the app looks for local model servers and ACP agents."
        >
          <View flexDirection="row" alignItems="center" gap={10}>
            <Text {...NOTE} flex={1}>
              Look for local models and agents
            </Text>
            <Toggle
              label="Look for local models and agents"
              checked={settings?.localDetection ?? true}
              onToggle={() => onLocalDetection(!(settings?.localDetection ?? true))}
              disabled={busy || settings === undefined}
            />
          </View>
        </Section>
      ) : null}
    </View>
  )
}

/** One provider in the list: its mark, its name, the line its status carries, and its update. */
function ProviderRow({ provider, onOpen }: { provider: Provider; onOpen: () => void }) {
  return (
    <View role="listitem">
      <View
        {...pressable(onOpen, `open ${provider.name}`)}
        flexDirection="row"
        alignItems="center"
        gap={12}
        paddingVertical={10}
        paddingHorizontal={8}
        borderRadius={8}
        backgroundColor={{ hover: palette.hoverRow }}
      >
        <ProviderMark name={provider.name} />
        <View flex={1} minWidth={0}>
          <Text {...NAME} {...LINE}>
            {provider.name}
          </Text>
          <Text {...META} {...LINE} marginTop={3}>
            {provider.status.line}
          </Text>
        </View>
        {provider.version?.available === undefined ? null : (
          <Pill label="Update available" tone="accent" />
        )}
      </View>
    </View>
  )
}

/** One ACP agent the person added by hand: what starts it, and the verbs that change that (§3). */
function AgentRow({
  agent,
  busy,
  onEdit,
  onDelete,
}: {
  agent: CustomAgent
  busy: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <View
      role="listitem"
      flexDirection="row"
      alignItems="center"
      gap={12}
      paddingVertical={10}
      paddingHorizontal={8}
      borderTopWidth={1}
      borderTopColor={palette.line}
    >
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
    </View>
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
        <View role="list" aria-label="found on this computer">
          {found.map((row) => {
            const agent = agents.find((entry) => entry.id === row.id)
            return (
              <View
                key={row.id}
                role="listitem"
                flexDirection="row"
                alignItems="center"
                gap={12}
                paddingVertical={10}
                paddingHorizontal={8}
                borderTopWidth={1}
                borderTopColor={palette.line}
              >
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
              </View>
            )
          })}
        </View>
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
        <Field label="search registry">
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
        <Verb label="search registry" onPress={() => void search()} disabled={busy || asking} />
      </View>
      {entries === undefined ? null : entries.length === 0 ? (
        <Text {...EMPTY} marginTop={10}>
          nothing matches that search
        </Text>
      ) : (
        <View marginTop={12} role="list" aria-label="registry entries">
          {entries.map((entry) => (
            <View
              key={`${entry.source}/${entry.id}`}
              role="listitem"
              flexDirection="row"
              alignItems="center"
              gap={12}
              paddingVertical={10}
              paddingHorizontal={8}
              borderTopWidth={1}
              borderTopColor={palette.line}
            >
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
            </View>
          ))}
        </View>
      )}
    </Section>
  )
}

/** One provider's own page (§3): what runs it, its settings, its models, its environment and its use. */
function ProviderPage({
  provider,
  catalog,
  settings,
  duckModels,
  busy,
  onOpen,
  onRestart,
  onCheckUpdate,
  onEntry,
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
            label={STATUS_WORD[provider.status.state]}
            tone={STATUS_TONE[provider.status.state]}
          />
        </View>
      </View>
      <Text {...META} marginTop={6}>
        {said.length === 0 ? provider.status.line : said.join(" · ")}
      </Text>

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
          <View flexDirection="row" alignItems="center" gap={12}>
            <Text {...LABEL} width={96}>
              version
            </Text>
            <Text {...MONO} flex={1}>
              {provider.version.version}
              {provider.version.installedBy === undefined
                ? ""
                : ` · installed by ${provider.version.installedBy}`}
            </Text>
          </View>
          {!verbs.includes("restart") ? null : (
            <View flexDirection="row" alignItems="center" gap={12} marginTop={10}>
              <Text {...LABEL} width={96}>
                restart
              </Text>
              <Text {...NOTE} flex={1}>
                Starts this provider's runtime again; a turn already running finishes first.
              </Text>
              <Verb label="restart" onPress={() => onRestart(provider.id)} disabled={busy} />
            </View>
          )}
        </Section>
      )}

      {provider.configSchema === undefined ? null : (
        <Section
          kicker="settings"
          note="What this provider itself reads, in the shape its source declares."
        >
          <SchemaForm
            schema={provider.configSchema}
            value={entry?.config}
            onChange={(next) =>
              write(ProviderEntrySchema.parse({ ...(entry ?? emptyEntry()), config: next }))
            }
            disabled={!editable}
            emptyNote="this provider takes no settings"
          />
        </Section>
      )}

      {provider.models.length === 0 ? null : (
        <ModelsSection provider={provider} entry={entry} disabled={!editable} onEntry={write} />
      )}

      <EnvironmentSection
        provider={provider}
        entry={entry}
        disabled={!editable}
        onEntry={write}
      />

      <Section kicker="use">
        <View flexDirection="row" alignItems="center" gap={12}>
          <View flex={1} minWidth={0}>
            <Text {...MONO}>Default for new ducks</Text>
            <Text {...NOTE} marginTop={3}>
              {first === undefined
                ? `New ducks start with the app default; ${provider.name} lists no model to start with.`
                : `New ducks start with ${provider.name}.`}
            </Text>
          </View>
          <Toggle
            label="Default for new ducks"
            checked={isDefault}
            onToggle={() =>
              onDefaultModel(
                isDefault || first === undefined
                  ? undefined
                  : { provider: provider.id, model: first.id },
              )
            }
            disabled={!editable || first === undefined}
          />
        </View>
        <View flexDirection="row" alignItems="center" gap={12}>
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
        </View>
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
        marginBottom={8}
        {...FIELD}
      />
      <View role="list" aria-label={`models of ${provider.id}`}>
        {listed.map((model) => {
          const on = !hidden.includes(model.id)
          return (
            <View
              key={model.id}
              role="listitem"
              flexDirection="row"
              alignItems="center"
              gap={12}
              paddingVertical={8}
              borderTopWidth={1}
              borderTopColor={palette.line}
            >
              <View flex={1} minWidth={0}>
                <Text {...NAME} {...LINE}>
                  {model.name}
                </Text>
                <Text {...MONO} {...LINE} marginTop={2}>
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
            </View>
          )
        })}
      </View>
    </Section>
  )
}

/**
 * The environment a provider's process gets (§3): named values the person sets here, which the
 * commands that ducks run can read. A name is edited by writing the row again, so a half-typed name
 * never becomes a key.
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
  const [name, setName] = useState("")
  const [value, setValue] = useState("")
  const [adding, setAdding] = useState(false)
  const vars = entry?.env ?? {}
  const named = Object.entries(vars)
  const key = name.trim()

  const add = () => {
    if (key === "") return
    onEntry({ ...(entry ?? emptyEntry()), env: { ...vars, [key]: value } })
    setName("")
    setValue("")
    setAdding(false)
  }

  return (
    <Section
      kicker="environment"
      action={
        <Verb label="+ add variable" onPress={() => setAdding(true)} disabled={disabled || adding} />
      }
      note={`API keys, base URLs and other settings that each ${provider.name} process gets. A change applies when the current turns end. The commands that ducks run can read these values.`}
    >
      <Text {...LABEL} marginBottom={6}>
        variables
      </Text>
      {named.length === 0 && !adding ? <Text {...NOTE}>no variable is set</Text> : null}
      {named.map(([variable, held]) => (
        <View
          key={variable}
          flexDirection="row"
          alignItems="flex-end"
          gap={8}
          paddingVertical={4}
        >
          <Text {...MONO} width={150} {...LINE}>
            {variable}
          </Text>
          <TextArea
            aria-label={`value for ${variable}`}
            placeholder="value"
            value={held}
            onChangeText={(next) =>
              onEntry({ ...(entry ?? emptyEntry()), env: { ...vars, [variable]: next } })
            }
            rows={1}
            flex={1}
            disabled={disabled}
            {...FIELD}
          />
          <Verb
            label="remove"
            onPress={() => {
              const kept = Object.entries(vars).filter(([other]) => other !== variable)
              onEntry({ ...(entry ?? emptyEntry()), env: Object.fromEntries(kept) })
            }}
            disabled={disabled}
            danger
          />
        </View>
      ))}
      {!adding ? null : (
        <View flexDirection="row" alignItems="flex-end" gap={8} paddingVertical={4}>
          <Field label="name">
            <TextArea
              aria-label="variable name"
              placeholder="NAME"
              value={name}
              onChangeText={setName}
              rows={1}
              width={150}
              disabled={disabled}
              {...FIELD}
            />
          </Field>
          <Field label="value">
            <TextArea
              aria-label="variable value"
              placeholder="value"
              value={value}
              onChangeText={setValue}
              rows={1}
              disabled={disabled}
              {...FIELD}
            />
          </Field>
          <Verb label="add variable" onPress={add} disabled={disabled || key === ""} />
          <Verb
            label="cancel"
            onPress={() => {
              setAdding(false)
              setName("")
              setValue("")
            }}
            disabled={disabled}
          />
        </View>
      )}
    </Section>
  )
}

/** A fresh app-owned entry, for a provider the settings document has not written yet (§3, §11). */
function emptyEntry(): ProviderEntry {
  return { hiddenModels: [], env: {}, enabled: true, config: {} }
}

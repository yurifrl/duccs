import type {
  McpServerConfig,
  RegisteredCapability,
  SaveTargetInfo,
  Settings,
  SettingsWrite,
} from "@duck/contracts"
import { useEffect, useState, type ReactNode } from "react"
import { Input, Text, TextArea, View } from "tamagui"

import { applyModeChoice, MODE_CHOICES, type ModeChoice, palette, readModeChoice } from "../theme"
import { pressable } from "./pressable"
import { SchemaForm } from "./SchemaForm"
import { shortPath } from "./short-path"

export type SettingsPaneProps = {
  settings: Settings | undefined
  models: readonly { provider: string; models: string[] }[]
  capabilities: readonly RegisteredCapability[]
  targets: readonly SaveTargetInfo[]
  /** The home folder, so a path reads as `~/…` (§7). */
  home: string | undefined
  /** The person's own folder of duck files, which is always read (§9). */
  definitionFolder: string | undefined
  busy: boolean
  onLoad: () => void
  onSave: (write: SettingsWrite) => void
}

const KICKER = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12.35px",
  fontWeight: "600",
  letterSpacing: 1.4,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const LABEL = {
  fontFamily: "mono",
  fontSize: 8.5,
  lineHeight: "8.5px",
  fontWeight: "600",
  letterSpacing: 0.94,
  textTransform: "uppercase",
  color: palette.faint,
} as const

const NOTE = {
  fontSize: 11,
  lineHeight: "15.5px",
  color: palette.faint,
} as const

const NAME = {
  fontSize: 13,
  lineHeight: "17.5px",
  fontWeight: "600",
  color: palette.ink,
} as const

const MONO = {
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "15.5px",
  fontWeight: "600",
  color: palette.ink,
} as const

const META = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "13px",
  letterSpacing: 0.28,
  color: palette.faint,
} as const

const CHIP = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "9.5px",
  fontWeight: "600",
  letterSpacing: 0.57,
  textTransform: "uppercase",
} as const

const LINK = {
  fontFamily: "mono",
  fontSize: 9.5,
  lineHeight: "12px",
  fontWeight: "600",
  letterSpacing: 0.38,
  color: palette.muted,
} as const

const EMPTY = {
  paddingVertical: 10,
  fontSize: 11.5,
  lineHeight: "16px",
  color: palette.faint,
} as const

const FIELD = {
  minHeight: 32,
  paddingVertical: 7,
  paddingHorizontal: 9,
  backgroundColor: palette.card,
  borderWidth: 1,
  borderColor: palette.line2,
  borderRadius: 7,
  color: palette.ink,
  placeholderTextColor: palette.placeholder,
  fontFamily: "mono",
  fontSize: 11.5,
  lineHeight: "17px",
  outline: "none",
} as const

/** A section of the page: a mono kicker, an optional line of plain speech, a hairline above. */
function Section({ kicker, note, children }: { kicker: string; note?: string; children: ReactNode }) {
  return (
    <View borderTopWidth={1} borderTopColor={palette.line} paddingTop={14} marginTop={20}>
      <Text {...KICKER} marginBottom={note === undefined ? 12 : 5}>
        {kicker}
      </Text>
      {note === undefined ? null : (
        <Text {...NOTE} marginBottom={12} maxWidth={560}>
          {note}
        </Text>
      )}
      {children}
    </View>
  )
}

/** A labelled field: the visible name above the control, which also carries it in the tree. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View flexDirection="column" gap={5} flex={1} minWidth={0}>
      <Text {...LABEL}>{label}</Text>
      {children}
    </View>
  )
}

/** A choice that is on or off: it reports the state, it does not act as a plain button. */
function ChipButton({
  label,
  on,
  onPress,
  disabled,
}: {
  label: string
  on: boolean
  onPress: () => void
  disabled: boolean
}) {
  return (
    <View
      {...pressable(
        () => {
          if (!disabled) onPress()
        },
        label,
        on,
      )}
      aria-disabled={disabled}
      borderWidth={1}
      borderColor={{ default: on ? palette.accentLine : palette.line2, hover: on ? palette.accent : palette.faint }}
      backgroundColor={on ? palette.accentSoft : palette.card}
      borderRadius={7}
      paddingVertical={5}
      paddingHorizontal={8}
      opacity={disabled ? 0.5 : 1}
    >
      <Text {...CHIP} color={on ? palette.accentDark : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/** A mono text control: a verb that belongs to one row. */
function Verb({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string
  onPress: () => void
  disabled: boolean
  danger?: boolean
}) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      borderRadius={5}
      paddingVertical={4}
      paddingHorizontal={5}
      opacity={disabled ? 0.45 : 1}
      backgroundColor={{ hover: palette.line }}
    >
      <Text {...LINK} color={danger ? palette.tra : palette.muted}>
        {label}
      </Text>
    </View>
  )
}

/** The one filled control of the page. */
function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return (
    <View
      {...pressable(() => {
        if (!disabled) onPress()
      }, label)}
      aria-disabled={disabled}
      alignSelf="flex-start"
      borderWidth={1}
      borderColor={palette.accentLine}
      borderRadius={7}
      backgroundColor={{ default: palette.accent, hover: palette.accentDark }}
      paddingVertical={7}
      paddingHorizontal={12}
      opacity={disabled ? 0.5 : 1}
    >
      <Text {...CHIP} fontSize={9} lineHeight="9px" color={palette.sendOn}>
        {label}
      </Text>
    </View>
  )
}

/** How the app looks on this device: it follows the system unless told otherwise. Applies at once. */
function LookSection() {
  const [choice, setChoice] = useState<ModeChoice>(readModeChoice)
  return (
    <Section kicker="look" note="Light or dark, on this device. System follows what the computer is set to.">
      <View flexDirection="row" gap={6} role="group" aria-label="look">
        {MODE_CHOICES.map((option) => (
          <ChipButton
            key={option}
            label={option}
            on={option === choice}
            onPress={() => {
              applyModeChoice(option)
              setChoice(option)
            }}
            disabled={false}
          />
        ))}
      </View>
    </Section>
  )
}

/**
 * The settings page (§11): the whole settings document, written whole. A key is
 * the one thing the document never carries, so it travels beside it, and the
 * draft is thrown away whenever a fresh document arrives.
 */
export function SettingsPane({
  settings,
  models,
  capabilities,
  targets,
  home,
  definitionFolder,
  busy,
  onLoad,
  onSave,
}: SettingsPaneProps) {
  const [draft, setDraft] = useState<Settings | undefined>(settings)
  const [key, setKey] = useState<{ provider: string; value: string } | undefined>(undefined)
  const [expanded, setExpanded] = useState<readonly string[]>([])
  const [addingProvider, setAddingProvider] = useState(false)
  const [newProvider, setNewProvider] = useState("")
  const [addingServer, setAddingServer] = useState(false)
  const [newServer, setNewServer] = useState("")
  const [newFolder, setNewFolder] = useState("")

  /** A reload wins: a new document identity replaces the draft and forgets a typed key. */
  useEffect(() => {
    setDraft(settings)
    setKey(undefined)
  }, [settings])

  if (draft === undefined) {
    return (
      <View flexDirection="column" maxWidth={720} width="100%" gap={12}>
        <Text {...KICKER}>settings</Text>
        <Text fontSize={14} lineHeight="20px" color={palette.slate}>
          settings have not been read yet
        </Text>
        <PrimaryButton label="load settings" onPress={onLoad} disabled={busy} />
        <LookSection />
      </View>
    )
  }

  const addFolder = () => {
    const folder = newFolder.trim()
    if (folder === "" || draft.definitionFolders.includes(folder)) return
    setDraft({ ...draft, definitionFolders: [...draft.definitionFolders, folder] })
    setNewFolder("")
  }

  const setProvider = (index: number, patch: { baseUrl?: string }) => {
    setDraft({
      ...draft,
      providers: draft.providers.map((provider, at) => (at === index ? { ...provider, ...patch } : provider)),
    })
  }

  const addProvider = () => {
    const id = newProvider.trim()
    if (id === "" || draft.providers.some((provider) => provider.id === id)) return
    setDraft({ ...draft, providers: [...draft.providers, { id, hasKey: false }] })
    setNewProvider("")
    setAddingProvider(false)
  }

  const setServer = (name: string, config: McpServerConfig) => {
    setDraft({ ...draft, mcp: { servers: { ...draft.mcp.servers, [name]: config } } })
  }

  const removeServer = (name: string) => {
    const { [name]: _removed, ...rest } = draft.mcp.servers
    setDraft({ ...draft, mcp: { servers: rest } })
  }

  const addServer = () => {
    const name = newServer.trim()
    if (name === "" || draft.mcp.servers[name] !== undefined) return
    setDraft({
      ...draft,
      mcp: { servers: { ...draft.mcp.servers, [name]: { transport: "stdio", command: "", args: [], env: {} } } },
    })
    setNewServer("")
    setAddingServer(false)
  }

  const setFolder = (id: string, folder: string) => {
    setDraft({ ...draft, saveFolders: { ...draft.saveFolders, [id]: folder } })
  }

  const setCapability = (id: string, next: unknown) => {
    setDraft({ ...draft, capabilityDefaults: { ...draft.capabilityDefaults, [id]: next } })
  }

  const toggleCapability = (id: string) => {
    setExpanded((open) => (open.includes(id) ? open.filter((value) => value !== id) : [...open, id]))
  }

  const modelRef = (provider: string, model: string) => {
    const thinking = draft.defaultModel?.thinking
    return thinking === undefined ? { provider, model } : { provider, model, thinking }
  }

  const chooseProvider = (group: { provider: string; models: string[] }) => {
    const kept = draft.defaultModel?.provider === group.provider ? draft.defaultModel.model : group.models[0]
    if (kept === undefined) return
    setDraft({ ...draft, defaultModel: modelRef(group.provider, kept) })
  }

  const chosen = models.find((group) => group.provider === draft.defaultModel?.provider)

  const save = () => {
    onSave(key === undefined ? { settings: draft } : { settings: draft, key })
  }

  return (
    <View flexDirection="column" maxWidth={720} width="100%">
      <Text {...KICKER}>settings</Text>
      <Text fontSize={13} lineHeight="19px" color={palette.muted} marginTop={6} maxWidth={600}>
        What every duck inherits: providers, the default model, capability defaults, MCP servers and the folders a save
        writes into.
      </Text>

      <LookSection />

      <Section
        kicker="providers"
        note="A key lives outside this document, so a read never echoes one back. The environment wins at read time."
      >
        {draft.providers.length === 0 ? <Text {...EMPTY}>no providers configured</Text> : null}
        {draft.providers.map((provider, index) => (
          <View
            key={provider.id}
            flexDirection="column"
            gap={9}
            paddingVertical={12}
            borderTopWidth={index === 0 ? 0 : 1}
            borderTopColor={palette.line}
          >
            <View flexDirection="row" alignItems="center" gap={8}>
              <Text {...MONO}>{provider.id}</Text>
              {provider.keyEnv === undefined ? null : <Text {...META}>{provider.keyEnv}</Text>}
              <Text {...META} marginLeft="auto" color={provider.hasKey ? palette.accent : palette.faint}>
                {provider.hasKey ? "key present" : "no key"}
              </Text>
            </View>

            <Field label="base url">
              <TextArea
                {...FIELD}
                aria-label={`base url for ${provider.id}`}
                placeholder="the provider's own endpoint"
                value={provider.baseUrl ?? ""}
                onChangeText={(text) => setProvider(index, { baseUrl: text.trim() === "" ? undefined : text })}
                rows={1}
                width="100%"
                disabled={busy}
              />
            </Field>

            <Field label="api key">
              <View flexDirection="row" alignItems="center" gap={8}>
                <Input
                  {...FIELD}
                  aria-label={`api key for ${provider.id}`}
                  type="password"
                  placeholder={provider.hasKey ? "key present" : "paste a key"}
                  value={key !== undefined && key.provider === provider.id ? key.value : ""}
                  onChangeText={(text) => setKey(text === "" ? undefined : { provider: provider.id, value: text })}
                  flex={1}
                  minWidth={0}
                  disabled={busy}
                />
                <Verb
                  label="clear"
                  onPress={() => setKey(undefined)}
                  disabled={busy || key === undefined || key.provider !== provider.id}
                />
              </View>
            </Field>
          </View>
        ))}

        {addingProvider ? (
          <View flexDirection="row" alignItems="center" gap={8} marginTop={10}>
            <TextArea
              {...FIELD}
              aria-label="new provider id"
              placeholder="provider id"
              value={newProvider}
              onChangeText={setNewProvider}
              rows={1}
              flex={1}
              minWidth={0}
              disabled={busy}
            />
            <PrimaryButton label="add" onPress={addProvider} disabled={busy} />
            <Verb
              label="cancel"
              onPress={() => {
                setAddingProvider(false)
                setNewProvider("")
              }}
              disabled={busy}
            />
          </View>
        ) : (
          <View
            {...pressable(() => setAddingProvider(true), "add a provider")}
            alignSelf="flex-start"
            marginTop={10}
            borderRadius={5}
            paddingVertical={4}
            paddingHorizontal={5}
            backgroundColor={{ hover: palette.line }}
          >
            <Text {...LINK}>+ provider</Text>
          </View>
        )}
      </Section>

      <Section kicker="default model" note="A duck with no model of its own falls back to this; empty keeps the app default.">
        <View flexDirection="column" gap={7}>
          <View flexDirection="row" flexWrap="wrap" gap={5}>
            <ChipButton
              label="app default"
              on={draft.defaultModel === undefined}
              onPress={() => setDraft({ ...draft, defaultModel: undefined })}
              disabled={busy}
            />
            {models.map((group) => (
              <ChipButton
                key={group.provider}
                label={group.provider}
                on={draft.defaultModel?.provider === group.provider}
                onPress={() => chooseProvider(group)}
                disabled={busy}
              />
            ))}
          </View>

          {chosen === undefined ? null : (
            <View flexDirection="row" flexWrap="wrap" gap={5}>
              {chosen.models.map((model) => (
                <ChipButton
                  key={model}
                  label={model}
                  on={draft.defaultModel?.provider === chosen.provider && draft.defaultModel.model === model}
                  onPress={() => setDraft({ ...draft, defaultModel: modelRef(chosen.provider, model) })}
                  disabled={busy}
                />
              ))}
            </View>
          )}
        </View>
      </Section>

      <Section
        kicker="capability defaults"
        note="The config a new grant of a capability starts from. The form is built from the capability's own schema."
      >
        {capabilities.length === 0 ? <Text {...EMPTY}>no capabilities registered</Text> : null}
        {capabilities.map((capability, index) => {
          const open = expanded.includes(capability.id)
          return (
            <View key={capability.id} borderTopWidth={index === 0 ? 0 : 1} borderTopColor={palette.line}>
              <View
                {...pressable(() => toggleCapability(capability.id), `${open ? "collapse" : "expand"} ${capability.id}`, open)}
                flexDirection="row"
                alignItems="flex-start"
                gap={8}
                paddingVertical={9}
                paddingHorizontal={2}
                backgroundColor={{ hover: palette.hoverRow }}
              >
                <View flex={1} minWidth={0} flexDirection="column" gap={2}>
                  <Text {...MONO}>{capability.id}</Text>
                  <Text {...NOTE}>{capability.description}</Text>
                </View>
                <Text fontFamily="mono" fontSize={11} lineHeight="15px" fontWeight="600" color={palette.faint}>
                  {open ? "−" : "+"}
                </Text>
              </View>

              {open ? (
                <View paddingBottom={13} paddingHorizontal={2}>
                  <SchemaForm
                    schema={capability.configSchema}
                    value={draft.capabilityDefaults[capability.id]}
                    onChange={(next) => setCapability(capability.id, next)}
                    disabled={busy}
                  />
                </View>
              ) : null}
            </View>
          )
        })}
      </Section>

      <Section
        kicker="mcp servers"
        note="Under mcp.servers.<name> in settings.json. A server's client starts when a duck holding its capability needs a tool."
      >
        {Object.entries(draft.mcp.servers).map(([name, config], index) => (
          <View
            key={name}
            flexDirection="column"
            gap={9}
            paddingVertical={11}
            borderTopWidth={index === 0 ? 0 : 1}
            borderTopColor={palette.line}
          >
            <View flexDirection="row" alignItems="center" gap={8}>
              <Text {...MONO} flexShrink={1}>
                {name}
              </Text>
              <View flexDirection="row" alignItems="center" gap={4} marginLeft="auto">
                <ChipButton
                  label="stdio"
                  on={config.transport === "stdio"}
                  onPress={() =>
                    setServer(name, config.transport === "stdio" ? config : { transport: "stdio", command: "", args: [], env: {} })
                  }
                  disabled={busy}
                />
                <ChipButton
                  label="http"
                  on={config.transport === "http"}
                  onPress={() => setServer(name, config.transport === "http" ? config : { transport: "http", url: "" })}
                  disabled={busy}
                />
              </View>
              <View
                {...pressable(() => removeServer(name), `remove the ${name} server`)}
                width={18}
                height={18}
                alignItems="center"
                justifyContent="center"
                borderRadius={5}
                backgroundColor={{ hover: palette.line }}
              >
                <Text fontFamily="mono" fontSize={11} lineHeight="11px" fontWeight="600" color={palette.faint}>
                  ×
                </Text>
              </View>
            </View>

            {config.transport === "stdio" ? (
              <>
                <Field label="command">
                  <TextArea
                    {...FIELD}
                    aria-label={`command for ${name}`}
                    value={config.command}
                    onChangeText={(text) => setServer(name, { ...config, command: text })}
                    rows={1}
                    width="100%"
                    disabled={busy}
                  />
                </Field>
                <Field label="arguments (comma separated)">
                  <TextArea
                    {...FIELD}
                    aria-label={`arguments for ${name}`}
                    value={config.args.join(", ")}
                    onChangeText={(text) =>
                      setServer(name, {
                        ...config,
                        args: text
                          .split(",")
                          .map((part) => part.trim())
                          .filter((part) => part.length > 0),
                      })
                    }
                    rows={1}
                    width="100%"
                    disabled={busy}
                  />
                </Field>
              </>
            ) : (
              <Field label="url">
                <TextArea
                  {...FIELD}
                  aria-label={`url for ${name}`}
                  value={config.url}
                  onChangeText={(text) => setServer(name, { ...config, url: text })}
                  rows={1}
                  width="100%"
                  disabled={busy}
                />
              </Field>
            )}
          </View>
        ))}

        {addingServer ? (
          <View flexDirection="row" alignItems="center" gap={8} marginTop={10}>
            <TextArea
              {...FIELD}
              aria-label="new mcp server name"
              placeholder="server name"
              value={newServer}
              onChangeText={setNewServer}
              rows={1}
              flex={1}
              minWidth={0}
              disabled={busy}
            />
            <PrimaryButton label="add" onPress={addServer} disabled={busy} />
            <Verb
              label="cancel"
              onPress={() => {
                setAddingServer(false)
                setNewServer("")
              }}
              disabled={busy}
            />
          </View>
        ) : (
          <View
            {...pressable(() => setAddingServer(true), "add an mcp server")}
            alignSelf="flex-start"
            marginTop={10}
            borderRadius={5}
            paddingVertical={4}
            paddingHorizontal={5}
            backgroundColor={{ hover: palette.line }}
          >
            <Text {...LINK}>+ server</Text>
          </View>
        )}
      </Section>

      <Section
        kicker="duck files"
        note="Optional. A duck can be written as a YAML file instead of in the interface: every file in these folders is listed in the marketplace, where you add it like any other duck."
      >
        <View flexDirection="row" alignItems="center" gap={8} paddingVertical={8}>
          <Text fontFamily="mono" fontSize={11.5} lineHeight="16px" color={palette.ink} flexShrink={1} wordBreak="break-all">
            {shortPath(definitionFolder ?? "", home) || "the ducks folder in the config folder"}
          </Text>
          <Text {...META}>yours, always read</Text>
        </View>
        {draft.definitionFolders.map((folder, index) => (
          <View
            key={folder}
            flexDirection="row"
            alignItems="center"
            gap={8}
            paddingVertical={8}
            borderTopWidth={1}
            borderTopColor={palette.line}
          >
            <Text fontFamily="mono" fontSize={11.5} lineHeight="16px" color={palette.ink} flexShrink={1} wordBreak="break-all">
              {shortPath(folder, home)}
            </Text>
            <View marginLeft="auto">
              <Verb
                label="remove"
                disabled={busy}
                onPress={() =>
                  setDraft({
                    ...draft,
                    definitionFolders: draft.definitionFolders.filter((_, at) => at !== index),
                  })
                }
              />
            </View>
          </View>
        ))}
        <View flexDirection="row" alignItems="center" gap={8} paddingTop={8}>
          <TextArea
            {...FIELD}
            aria-label="a folder of duck files to add"
            placeholder="another folder, as a full path or ~/…"
            value={newFolder}
            onChangeText={(text) => setNewFolder(text.replace(/\n/g, ""))}
            rows={1}
            flex={1}
            disabled={busy}
          />
          <Verb label="add folder" disabled={busy || newFolder.trim() === ""} onPress={addFolder} />
        </View>
      </Section>

      <Section kicker="save folders" note="Where a save target writes. Empty leaves the folder to the target's own default.">
        {targets.length === 0 ? <Text {...EMPTY}>no save targets registered</Text> : null}
        {targets.map((target, index) => (
          <View
            key={target.id}
            flexDirection="column"
            gap={7}
            paddingVertical={10}
            borderTopWidth={index === 0 ? 0 : 1}
            borderTopColor={palette.line}
          >
            <View flexDirection="row" alignItems="center" gap={8}>
              <Text {...NAME}>{target.name}</Text>
              <Text {...META}>{target.id}</Text>
            </View>
            <Field label="folder">
              <TextArea
                {...FIELD}
                aria-label={`folder for ${target.id}`}
                placeholder="a path, or empty for the target's own"
                value={draft.saveFolders[target.id] ?? ""}
                onChangeText={(text) => setFolder(target.id, text)}
                rows={1}
                width="100%"
                disabled={busy}
              />
            </Field>
          </View>
        ))}
      </Section>

      <View
        flexDirection="row"
        alignItems="center"
        gap={10}
        marginTop={22}
        paddingTop={14}
        borderTopWidth={1}
        borderTopColor={palette.line}
      >
        <PrimaryButton label="save" onPress={save} disabled={busy} />
        <Verb label="reload" onPress={onLoad} disabled={busy} />
        <Text {...META} marginLeft="auto">
          {key === undefined ? "no key typed" : `a key for ${key.provider} will be written`}
        </Text>
      </View>
    </View>
  )
}
